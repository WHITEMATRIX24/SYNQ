-- Tasks become one detailed write-up per person per day (was many short one-liners).
alter table public.tasks drop constraint if exists tasks_title_check;
alter table public.tasks add constraint tasks_title_check check (char_length(title) between 1 and 5000);

-- One task per person per day. Days before this change keep the several short tasks they already have.
create unique index if not exists tasks_one_per_day on public.tasks (user_id, date) where date >= date '2026-12-08';
