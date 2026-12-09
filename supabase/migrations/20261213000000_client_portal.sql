-- Client portal: clients sign in at /client, follow the projects given to them (stages, progress, what was delivered and
-- what is planned, all read from the leads' sprint targets) and ask for new projects. The CEO and the super admin manage
-- clients from the Clients tab. Run after 20261212000000_company_wfh_days.sql. Until it runs, /client and /clients ask for it.
-- A client is a sign-in with a clients row and no profiles row, so staff lists, attendance, reports and messages (which all
-- read profiles) never include clients.

create table public.clients (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,32}$'),
  name text not null check (char_length(name) between 1 and 80),     -- the contact person
  company text not null check (char_length(company) between 1 and 80),
  active boolean not null default true,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- The projects each client can see.
create table public.client_projects (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  project_id bigint not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (client_id, project_id)
);
create index client_projects_project on public.client_projects (project_id);

-- A client asks for a new project. Accepted requests point at the project they became; a client may withdraw (delete)
-- a request only while it waits.
create table public.client_requests (
  id bigint generated always as identity primary key,
  client_id uuid not null references public.clients (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  details text not null check (char_length(details) between 1 and 2000),
  wanted_by date,
  status text not null default 'waiting' check (status in ('waiting', 'accepted', 'declined')),
  project_id bigint references public.projects (id) on delete set null,
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 1000),
  created_at timestamptz not null default now(),
  constraint client_requests_decided_ck check ((status = 'waiting') = (decided_at is null))
);
create index client_requests_client on public.client_requests (client_id);
create index client_requests_waiting on public.client_requests (created_at) where status = 'waiting';

-- Same model as every other table: the browser never reads tables directly; the server checks access.
alter table public.clients enable row level security;
alter table public.client_projects enable row level security;
alter table public.client_requests enable row level security;

notify pgrst, 'reload schema';
