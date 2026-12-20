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

delete from public.waitlist w
using public.participants p
where w.application_id = p.id;
