update public.applications
set complete = false
where complete = true
  and (
    nullif(btrim(application_question_1), '') is null
    or nullif(btrim(application_question_2), '') is null
    or nullif(btrim(application_question_3), '') is null
    or nullif(btrim(application_question_4), '') is null
  );
