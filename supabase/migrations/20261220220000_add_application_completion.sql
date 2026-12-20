do $$
begin
  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'applications'
      and column_name = 'complete'
  ) then
    alter table public.applications
      add column complete boolean not null default false;
    update public.applications
    set complete = true
    where nullif(btrim(application_question_1), '') is not null
      and nullif(btrim(application_question_2), '') is not null
      and nullif(btrim(application_question_3), '') is not null
      and nullif(btrim(application_question_4), '') is not null;
  end if;
end;
$$;
