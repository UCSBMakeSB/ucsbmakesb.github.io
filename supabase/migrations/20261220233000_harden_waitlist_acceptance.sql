  alter table public.decisions
    add column if not exists accepted_from_waitlist boolean not null default false;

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

  update public.decisions d
  set accepted_from_waitlist = true
  from public.waitlist w
  where w.application_id = d.application_id
    and d.reviewed
    and d.accepted is true;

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

  drop trigger if exists waitlist_enforce_deadline on public.waitlist;
  create trigger waitlist_enforce_deadline
  before insert on public.waitlist
  for each row
  execute function public.enforce_waitlist_deadline();
