-- Run after schema.sql to create the application decisions table.
-- Safe to re-run.

create table if not exists public.decisions (
  application_id uuid primary key
    references public.applications(id) on delete restrict,
  user_id uuid references auth.users(id) on delete set null,
  first_name text not null,
  last_name text not null,
  email text not null,
  reviewed boolean not null default false,
  reviewer_name text,
  reviewed_at timestamptz,
  accepted boolean,
  reviewer_comments text
);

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
