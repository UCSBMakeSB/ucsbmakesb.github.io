-- Run after schema.sql to create confirmed participants and the waitlist.
-- Safe to re-run.

create table if not exists public.participants (
  id uuid primary key
    references public.applications(id) on delete restrict,
  user_id uuid not null unique
    references auth.users(id) on delete restrict,
  accepted_at timestamptz not null default now(),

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

alter table public.participants enable row level security;
alter table public.waitlist enable row level security;

revoke all on public.participants from anon, authenticated;
revoke all on public.waitlist from anon, authenticated;
grant select, insert, update, delete on public.participants to service_role;
grant select, insert, update, delete on public.waitlist to service_role;
