-- Incentive sprints: team leads pick the projects they work on and set targets for every 10-day sprint;
-- the CEO (admin) and the super admin review each claim and set the incentive.
-- Run after 20261207000000_interns_avatars.sql.
-- The calendar follows the company claim form: Sprint 1 is the 1st–10th, Sprint 2 the 11th–20th, Sprint 3 the 21st to the
-- last day of the month. A claim is due the day after its sprint ends and pays at most ₹5,000 (so at most ₹15,000 a month).

-- Client projects, WhiteMatrix internal projects and internal tools. Shared by every lead; archived, never deleted.
create table public.projects (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('client', 'internal', 'tool')),
  client text check (client is null or char_length(client) between 1 and 80),
  created_by uuid references public.profiles (id) on delete set null,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index projects_name_ci on public.projects (lower(name));

-- The projects each lead is working on: the ones their sprint targets are set against.
create table public.lead_projects (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.profiles (id) on delete cascade,
  project_id bigint not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (lead_id, project_id)
);

-- One claim per lead per sprint, created when the lead first writes to it.
create table public.sprints (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.profiles (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  trainee_kpi text check (trainee_kpi in ('yes', 'exception', 'no')), -- a trainee joined this month / none, exception requested / none
  extras text check (extras is null or char_length(extras) <= 2000),   -- additional team achievements and contributions
  notes text check (notes is null or char_length(notes) <= 2000),     -- dependencies, blockers, approved exceptions
  status text not null default 'open' check (status in ('open', 'submitted', 'approved', 'returned')),
  submitted_at timestamptz,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  amount integer check (amount between 0 and 5000),
  review_note text check (review_note is null or char_length(review_note) <= 1000),
  created_at timestamptz not null default now(),
  unique (lead_id, starts_on),
  constraint sprints_calendar_ck check (extract(day from starts_on) in (1, 11, 21) and ends_on - starts_on between 7 and 10),
  constraint sprints_amount_ck check ((status = 'approved') = (amount is not null))
);

-- A sprint's targets: one row per milestone, against one of the lead's projects. done_on is the completion date.
create table public.sprint_targets (
  id bigint generated always as identity primary key,
  sprint_id bigint not null references public.sprints (id) on delete cascade,
  project_id bigint not null references public.projects (id),
  milestone text not null check (milestone in ('takeover', 'mvp', 'uat', 'uat_fix', 'production', 'other')),
  title text not null check (char_length(title) between 1 and 300),
  done_on date,
  evidence text check (evidence is null or char_length(evidence) <= 500), -- a link or task reference
  created_at timestamptz not null default now()
);
create index sprint_targets_sprint on public.sprint_targets (sprint_id);
create index sprint_targets_project on public.sprint_targets (project_id);

-- Same model as every other table: the browser never reads tables directly; the server checks access.
alter table public.projects enable row level security;
alter table public.lead_projects enable row level security;
alter table public.sprints enable row level security;
alter table public.sprint_targets enable row level security;
