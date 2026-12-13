-- The tech leads' day planner: time blocks on a day (deep work, meetings, reviews, admin, breaks), each optionally on one
-- of the lead's projects, ticked off as the day goes. A lead only ever sees and changes their own plan; the server checks.
-- Run after 20261215000000_bd_pipeline.sql. Until it runs, the Day planner tab asks for it.

create table public.plan_blocks (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  starts smallint not null check (starts between 0 and 1439),                  -- minutes after midnight
  ends smallint not null check (ends <= 1440),
  title text not null check (char_length(title) between 1 and 120),
  kind text not null default 'focus' check (kind in ('focus', 'meeting', 'review', 'admin', 'break')),
  project_id bigint references public.projects (id) on delete set null,
  note text check (note is null or char_length(note) <= 500),
  done boolean not null default false,
  created_at timestamptz not null default now(),
  constraint plan_blocks_span_ck check (ends - starts >= 5)
);
create index plan_blocks_owner_day on public.plan_blocks (owner_id, day, starts);

-- Same model as every other table: the browser never reads tables directly; the server checks access.
alter table public.plan_blocks enable row level security;

notify pgrst, 'reload schema';
