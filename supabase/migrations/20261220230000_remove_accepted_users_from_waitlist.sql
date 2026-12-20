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
