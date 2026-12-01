-- Run after the reviewers migration. Replace the sample name and email.
insert into public.reviewers (name, email)
values ('Sample Reviewer', 'reviewer@example.com')
returning id;
