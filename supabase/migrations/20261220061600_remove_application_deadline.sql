drop trigger if exists application_drafts_enforce_deadline
  on public.application_drafts;

drop function if exists public.enforce_application_draft_deadline();

alter table public.deadlines
  drop column if exists application_deadline;
