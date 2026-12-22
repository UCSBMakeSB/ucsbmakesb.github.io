create table if not exists public.reviewers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null,
  applicant_range_start integer,
  applicant_range_end integer,
  complete boolean not null default false
);

alter table public.decisions
  add column if not exists reviewer_id uuid
  references public.reviewers(id) on delete set null;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'decisions'
      and column_name = 'reviewer_email'
  ) then
    execute $migration$
      insert into public.reviewers (name, email)
      select distinct on (lower(d.reviewer_email))
        coalesce(nullif(btrim(d.reviewer_name), ''), d.reviewer_email),
        d.reviewer_email
      from public.decisions d
      where d.reviewer_email is not null
        and btrim(d.reviewer_email) <> ''
        and not exists (
          select 1
          from public.reviewers r
          where lower(r.email) = lower(d.reviewer_email)
        )
      order by lower(d.reviewer_email), d.reviewer_email, d.reviewer_name
    $migration$;

    execute $migration$
      update public.decisions d
      set reviewer_id = (
        select r.id
        from public.reviewers r
        where lower(r.email) = lower(d.reviewer_email)
        order by r.id
        limit 1
      )
      where d.reviewer_id is null
        and d.reviewer_email is not null
    $migration$;

    alter table public.decisions drop column reviewer_email;
  end if;
end;
$$;

alter table public.reviewers enable row level security;

revoke all on public.reviewers from anon, authenticated;
grant select, insert, update, delete on public.reviewers to service_role;
