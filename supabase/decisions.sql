-- Run after schema.sql and deadlines.sql to create the application decisions table.
-- Safe to re-run.

create table if not exists public.decisions (
  application_id uuid primary key
    references public.applications(id) on delete restrict,
  user_id uuid references auth.users(id) on delete set null,
  first_name text not null,
  last_name text not null,
  email text not null,
  reviewed boolean not null default false,
  wave integer not null default 1
    references public.deadlines(wave_id),
  reviewer_name text,
  reviewed_at timestamptz,
  accepted boolean,
  accepted_from_waitlist boolean not null default false,
  reviewer_comments text
);

alter table public.decisions
  add column if not exists wave integer,
  add column if not exists accepted_from_waitlist boolean not null default false;

update public.decisions
set wave = 1
where wave is null;

alter table public.decisions
  alter column wave set default 1,
  alter column wave set not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'decisions_wave_fkey'
      and conrelid = 'public.decisions'::regclass
  ) then
    alter table public.decisions
      add constraint decisions_wave_fkey
      foreign key (wave) references public.deadlines(wave_id);
  end if;
end;
$$;

alter table public.decisions
  drop column if exists complete,
  drop column if exists completed,
  drop column if exists reviewer_id,
  drop column if exists reviewer_email;

drop table if exists public.reviewers;

alter table public.decisions enable row level security;

revoke all on public.decisions from anon, authenticated;
revoke delete on public.decisions from service_role;
grant select, insert, update on public.decisions to service_role;
