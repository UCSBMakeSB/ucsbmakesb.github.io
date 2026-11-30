-- Run after schema.sql to create the application decisions table.
-- Safe to re-run.

create table if not exists public.decisions (
  application_id uuid primary key
    references public.applications(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  email text not null,
  complete boolean not null default false,
  reviewed boolean not null default false,
  reviewer_name text,
  reviewer_email text,
  reviewed_at timestamptz,
  accepted boolean,
  reviewer_comments text
);

alter table public.decisions enable row level security;

revoke all on public.decisions from anon, authenticated;
grant select, insert, update, delete on public.decisions to service_role;
