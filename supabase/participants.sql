-- Run after schema.sql, deadlines.sql, and decisions.sql.
-- Creates confirmed participants and the waitlist.
-- Safe to re-run.

create table if not exists public.teams (
  id uuid primary key,
  name text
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

revoke all on public.participants from anon, authenticated;
revoke all on public.waitlist from anon, authenticated;
revoke all on public.teams from anon, authenticated;
grant select, insert, update, delete on public.participants to service_role;
grant select, insert, update, delete on public.waitlist to service_role;
grant select, insert, update, delete on public.teams to service_role;
