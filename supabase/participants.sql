-- Run after schema.sql, deadlines.sql, and decisions.sql.
-- Creates confirmed participants and the waitlist.
-- Safe to re-run.

create table if not exists public.teams (
  id uuid primary key,
  name text,
  created_at timestamptz not null default now()
);

create table if not exists public.participants (
  id uuid primary key
    references public.applications(id) on delete restrict,
  user_id uuid not null unique
    references auth.users(id) on delete restrict,
  accepted_at timestamptz not null default now(),
  team_id uuid references public.teams(id),

  preferred_first_name text not null,
  last_name text not null,
  email text not null,
  mobile_number text not null,
  emergency_contact_name text not null,
  emergency_contact_mobile_number text not null,

  major text not null,
  year text not null,
  age text not null,
  country text not null,
  school text not null,
  food_allergies text,
  prior_hackathon_experience boolean not null,
  resume_path text
);

alter table public.teams
  add column if not exists created_at timestamptz not null default now();
alter table public.teams
  add column if not exists creator_id uuid
    references public.participants(id) on delete restrict;

create table if not exists public.team_codes (
  team_id uuid primary key
    references public.teams(id) on delete cascade,
  team_code text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint team_codes_code_format
    check (team_code ~ '^[A-Z0-9]{6}$'),
  constraint team_codes_expiration
    check (expires_at > created_at),
  constraint team_codes_team_code_unique unique (team_code)
);

create table if not exists public.waitlist (
  application_id uuid primary key
    references public.applications(id) on delete restrict,
  rank integer not null check (rank > 0),
  joined_at timestamptz not null default now(),
  constraint waitlist_rank_unique unique (rank)
);

create or replace function public.enforce_waitlist_deadline()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  current_deadline timestamptz;
begin
  select deadline_wave.waitlist_deadline
    into current_deadline
    from public.decisions as decision
    join public.deadlines as deadline_wave
      on deadline_wave.wave_id = decision.wave
    where decision.application_id = new.application_id
      and decision.reviewed
      and decision.accepted = false
    for update of decision;

  if not found then
    raise exception using
      errcode = 'P0001',
      message = 'WAITLIST_DECISION_NOT_ELIGIBLE';
  end if;

  if current_deadline is not null and clock_timestamp() > current_deadline then
    raise exception using
      errcode = 'P0001',
      message = 'WAITLIST_DEADLINE_PASSED';
  end if;

  return new;
end;
$$;

create or replace function public.enforce_admission_acceptance_deadline()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  current_deadline timestamptz;
begin
  select deadline_wave.admission_acceptance_deadline
    into current_deadline
    from public.decisions as decision
    join public.deadlines as deadline_wave
      on deadline_wave.wave_id = decision.wave
    where decision.application_id = new.id
      and decision.reviewed
      and decision.accepted = true;

  if current_deadline is not null and clock_timestamp() > current_deadline then
    raise exception using
      errcode = 'P0001',
      message = 'ADMISSION_ACCEPTANCE_DEADLINE_PASSED';
  end if;

  return new;
end;
$$;

drop trigger if exists waitlist_enforce_deadline on public.waitlist;
create trigger waitlist_enforce_deadline
before insert on public.waitlist
for each row
execute function public.enforce_waitlist_deadline();

drop trigger if exists participants_enforce_acceptance_deadline
  on public.participants;
create trigger participants_enforce_acceptance_deadline
before insert on public.participants
for each row
execute function public.enforce_admission_acceptance_deadline();

create or replace function public.remove_waitlist_entry_for_participant()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  delete from public.waitlist where application_id = new.id;
  return new;
end;
$$;

drop trigger if exists participants_remove_waitlist_entry on public.participants;
create trigger participants_remove_waitlist_entry
after insert on public.participants
for each row
execute function public.remove_waitlist_entry_for_participant();

create or replace function public.remove_waitlist_entry_for_accepted_decision()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.reviewed is true and new.accepted is true then
    delete from public.waitlist where application_id = new.application_id;
    if found then
      new.accepted_from_waitlist := true;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists decisions_remove_waitlist_entry_on_acceptance
  on public.decisions;
create trigger decisions_remove_waitlist_entry_on_acceptance
before insert or update on public.decisions
for each row
execute function public.remove_waitlist_entry_for_accepted_decision();

delete from public.waitlist w
using public.participants p
where w.application_id = p.id;

update public.decisions d
set accepted_from_waitlist = true
from public.waitlist w
where w.application_id = d.application_id
  and d.reviewed
  and d.accepted is true;

alter table public.participants enable row level security;
alter table public.waitlist enable row level security;
alter table public.teams enable row level security;
alter table public.team_codes enable row level security;
revoke all on public.participants from anon, authenticated;
revoke all on public.waitlist from anon, authenticated;
revoke all on public.teams from anon, authenticated;
revoke all on public.team_codes from anon, authenticated;
grant select, insert, update, delete on public.participants to service_role;
grant select, insert, update, delete on public.waitlist to service_role;
grant select, insert, update, delete on public.teams to service_role;
grant select, insert, update, delete on public.team_codes to service_role;

create or replace function public.leave_oasis_team(
  p_participant_id uuid,
  p_team_name text
)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  current_team_id uuid;
  locked_team_id uuid;
  current_team public.teams%rowtype;
  member_count integer;
  replacement_creator_id uuid;
  updated_count integer;
begin
  select participant.team_id
    into current_team_id
    from public.participants as participant
    where participant.id = p_participant_id;

  if not found or current_team_id is null then
    return jsonb_build_object('error', 'not_on_team');
  end if;

  select team.*
    into current_team
    from public.teams as team
    where team.id = current_team_id
    for update;

  if not found then
    return jsonb_build_object('error', 'team_not_found');
  end if;

  select participant.team_id
    into locked_team_id
    from public.participants as participant
    where participant.id = p_participant_id
    for update;

  if not found or locked_team_id is null then
    return jsonb_build_object('error', 'not_on_team');
  end if;
  if locked_team_id <> current_team_id then
    return jsonb_build_object('error', 'membership_changed');
  end if;

  if (current_team.name collate "C") is distinct from
    (p_team_name collate "C") then
    return jsonb_build_object('error', 'team_name_mismatch');
  end if;

  select count(*)::integer
    into member_count
    from public.participants as participant
    where participant.team_id = current_team_id;

  if member_count = 0 then
    return jsonb_build_object('error', 'not_on_team');
  end if;

  if member_count = 1 then
    update public.participants
      set team_id = null
      where id = p_participant_id
        and team_id = current_team_id;

    get diagnostics updated_count = row_count;
    if updated_count <> 1 then
      return jsonb_build_object('error', 'membership_changed');
    end if;

    delete from public.teams where id = current_team_id;
    return jsonb_build_object(
      'status', 'disbanded',
      'teamName', current_team.name
    );
  end if;

  if current_team.creator_id = p_participant_id then
    select participant.id
      into replacement_creator_id
      from public.participants as participant
      where participant.team_id = current_team_id
        and participant.id <> p_participant_id
      order by random()
      limit 1;

    if replacement_creator_id is null then
      return jsonb_build_object('error', 'replacement_creator_not_found');
    end if;
  end if;

  update public.participants
    set team_id = null
    where id = p_participant_id
      and team_id = current_team_id;

  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    return jsonb_build_object('error', 'membership_changed');
  end if;

  if replacement_creator_id is not null then
    update public.teams
      set creator_id = replacement_creator_id
      where id = current_team_id;
  end if;

  return jsonb_build_object(
    'status', 'left',
    'teamName', current_team.name,
    'newCreatorId', replacement_creator_id
  );
end;
$$;

revoke all on function public.leave_oasis_team(uuid, text)
  from public, anon, authenticated;
grant execute on function public.leave_oasis_team(uuid, text)
  to service_role;
