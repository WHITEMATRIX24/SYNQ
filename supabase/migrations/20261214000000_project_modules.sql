-- Module-wise tracking, project teams and a client conversation per project. Leads on a project (and the CEO and the super
-- admin) split it into modules, each with one person in charge, a status, progress and a due date; name who works on the
-- project and in what role; and talk with the client. Clients read all of it on their portal and can write back.
-- Run after 20261213000000_client_portal.sql. Until it runs, project pages and the portal simply show no modules.

create table public.project_modules (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  details text check (details is null or char_length(details) <= 500),
  status text not null default 'planned' check (status in ('planned', 'building', 'testing', 'done', 'on_hold')),
  progress smallint not null default 0 check (progress between 0 and 100),
  owner_id uuid references public.profiles (id) on delete set null,   -- the person in charge
  due_on date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_modules_done_ck check (status <> 'done' or progress = 100)
);
create index project_modules_project on public.project_modules (project_id);
create index project_modules_owner on public.project_modules (owner_id);

-- Who works on a project and as what ("Frontend", "QA", "Project manager"). Leads come from lead_projects.
create table public.project_members (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (char_length(role) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (project_id, user_id)
);
create index project_members_user on public.project_members (user_id);

-- One conversation per project between White Matrix and the clients who follow it. A note is written by staff or by a client.
create table public.project_notes (
  id bigint generated always as identity primary key,
  project_id bigint not null references public.projects (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  client_id uuid references public.clients (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  constraint project_notes_one_author check (author_id is null or client_id is null)
);
create index project_notes_project on public.project_notes (project_id, created_at desc);

-- Same model as every other table: the browser never reads tables directly; the server checks access.
alter table public.project_modules enable row level security;
alter table public.project_members enable row level security;
alter table public.project_notes enable row level security;

notify pgrst, 'reload schema';
