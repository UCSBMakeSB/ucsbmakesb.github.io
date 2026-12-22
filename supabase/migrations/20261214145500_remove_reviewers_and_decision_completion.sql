alter table public.decisions
  drop column if exists complete,
  drop column if exists completed,
  drop column if exists reviewer_id,
  drop column if exists reviewer_email;

drop table if exists public.reviewers;
