alter table public.decisions
  drop constraint if exists decisions_application_id_fkey,
  add constraint decisions_application_id_fkey
    foreign key (application_id)
    references public.applications(id)
    on delete restrict;

alter table public.decisions
  drop constraint if exists decisions_user_id_fkey,
  add constraint decisions_user_id_fkey
    foreign key (user_id)
    references auth.users(id)
    on delete set null;

revoke delete on public.decisions from service_role;
grant select, insert, update on public.decisions to service_role;
