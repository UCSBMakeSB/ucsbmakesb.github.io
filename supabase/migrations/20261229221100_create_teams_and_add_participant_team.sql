create table if not exists public.teams (
  id uuid primary key,
  name text
);

alter table public.teams enable row level security;

revoke all on public.teams from anon, authenticated;
grant select, insert, update, delete on public.teams to service_role;

do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'participants'
      and column_name = 'team_id'
  ) then
    alter table public.participants
      add column team_id uuid references public.teams(id);

    update public.participants
    set team_id = null;
  end if;
end;
$$;
