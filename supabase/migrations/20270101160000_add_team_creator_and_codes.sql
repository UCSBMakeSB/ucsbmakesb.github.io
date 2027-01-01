alter table public.teams
  add column if not exists created_at timestamptz not null default now();

alter table public.teams
  add column if not exists creator_id uuid
    references public.participants(id) on delete restrict;

create table if not exists public.team_codes (
  team_id uuid primary key
    references public.teams(id) on delete cascade,
  team_code text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  constraint team_codes_code_format
    check (team_code ~ '^[A-Z0-9]{6}$'),
  constraint team_codes_expiration
    check (expires_at > created_at),
  constraint team_codes_team_code_unique unique (team_code)
);

alter table public.team_codes enable row level security;

revoke all on public.team_codes from anon, authenticated;
grant select, insert, update, delete on public.team_codes to service_role;
