-- Synq: complete database setup in ONE paste.
-- Supabase → SQL Editor → New query → paste this whole file → Run. Safe on a fresh project.
-- (Same as running every file in migrations/, 2026120500… to 2026121300…, in order. Do not run both.)
-- Generated from supabase/migrations/ — edit those, then regenerate.


-- ======== migrations/20261205000000_init.sql ========
-- Synq daily tracker schema.
-- Security model: RLS is ON for every table with NO policies, so the browser (anon/publishable key)
-- can read or write nothing. All data goes through the Next.js server (secret key) which checks roles,
-- and punches go through punch(), which stamps the database clock so times can't be faked.

create type public.app_role as enum ('superadmin', 'admin', 'lead', 'employee');
-- Every lead, employee and team belongs to one division. The CEO (admin) and super admin sit above both.
create type public.division as enum ('tech', 'bd');

-- The company's working timezone. "Today" for punches and tasks is computed in this zone.
create or replace function public.company_tz() returns text
language sql immutable as $$ select 'Asia/Kolkata'::text $$;

create or replace function public.company_today() returns date
language sql stable as $$ select (now() at time zone public.company_tz())::date $$;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9._-]{3,32}$'),
  name text not null check (char_length(name) between 1 and 80),
  role public.app_role not null,
  division public.division,
  team_id bigint,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profiles_division_ck check ((role in ('lead', 'employee')) = (division is not null)),
  constraint profiles_team_ck check (team_id is null or role = 'employee')
);

create table public.teams (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 1 and 60),
  division public.division not null,
  lead_id uuid unique references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index teams_name_ci on public.teams (lower(name));

alter table public.profiles
  add constraint profiles_team_fk foreign key (team_id) references public.teams (id) on delete set null;
create index profiles_team on public.profiles (team_id);

-- A team's lead and members must be in the team's division (the app checks too; this makes it impossible to break).
create or replace function public.enforce_division() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'profiles' then
    if new.team_id is not null and not exists (select 1 from teams where id = new.team_id and division = new.division) then
      raise exception 'An employee can only join a team in their own division.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and exists (select 1 from teams where lead_id = new.id and (new.role <> 'lead' or division is distinct from new.division)) then
      raise exception 'Move this lead off their team before changing their role or division.' using errcode = 'P0001';
    end if;
  else
    if new.lead_id is not null and not exists (select 1 from profiles where id = new.lead_id and role = 'lead' and division = new.division) then
      raise exception 'A team lead must be a lead in the team''s division.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and new.division <> old.division and exists (select 1 from profiles where team_id = new.id) then
      raise exception 'Move the members out before changing the team''s division.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger profiles_division before insert or update on public.profiles for each row execute function public.enforce_division();
create trigger teams_division before insert or update on public.teams for each row execute function public.enforce_division();

create table public.attendance (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date not null,
  punch_in timestamptz not null,
  punch_out timestamptz,
  unique (user_id, date),
  check (punch_out is null or punch_out >= punch_in)
);
create index attendance_date on public.attendance (date);

create table public.tasks (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date not null,
  title text not null check (char_length(title) between 1 and 500),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  rating smallint check (rating between 1 and 5),
  feedback text check (feedback is null or char_length(feedback) <= 1000),
  rated_by uuid references public.profiles (id) on delete set null,
  rated_at timestamptz
);
create index tasks_user_date on public.tasks (user_id, date);
create index tasks_date on public.tasks (date);

create table public.audit (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  detail text,
  at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.attendance enable row level security;
alter table public.tasks enable row level security;
alter table public.audit enable row level security;

-- One-button punch. Uses the signed-in user (auth.uid()) and the database clock (now()).
-- Nobody can pass a time in, and there is no update path for attendance outside this function.
create or replace function public.punch(p_action text) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  d date := public.company_today();
  prof public.profiles;
  cur public.attendance;
begin
  select * into prof from public.profiles where id = uid;
  if prof.id is null or not prof.active or prof.role not in ('lead', 'employee') then
    raise exception 'You do not have access to punch in.' using errcode = 'P0001';
  end if;

  select * into cur from public.attendance where user_id = uid and date = d;
  if cur.id is null then -- a shift that crossed midnight can still be closed
    select * into cur from public.attendance
      where user_id = uid and punch_out is null and punch_in > now() - interval '16 hours'
      order by punch_in desc limit 1;
  end if;

  if p_action = 'in' then
    if cur.id is not null and cur.punch_out is null then raise exception 'You are already punched in.' using errcode = 'P0001'; end if;
    if cur.id is not null then raise exception 'You have already punched in and out today.' using errcode = 'P0001'; end if;
    insert into public.attendance (user_id, date, punch_in) values (uid, d, now()) returning * into cur;
  elsif p_action = 'out' then
    if cur.id is null then raise exception 'You have not punched in yet.' using errcode = 'P0001'; end if;
    if cur.punch_out is not null then raise exception 'You have already punched out today.' using errcode = 'P0001'; end if;
    update public.attendance set punch_out = now() where id = cur.id and punch_out is null returning * into cur;
  else
    raise exception 'Unknown punch action.' using errcode = 'P0001';
  end if;
  return cur;
end $$;

revoke all on function public.punch(text) from public, anon;
grant execute on function public.punch(text) to authenticated;

-- ======== migrations/20261206000000_ceo_feedback.sql ========
-- CEO feedback: a like / dislike on any task, and direct messages (to-dos and notes) to a person.
-- Run after 20261205000000_init.sql.

alter table public.tasks
  add column ceo_reaction smallint check (ceo_reaction in (-1, 1)),
  add column ceo_reacted_by uuid references public.profiles (id) on delete set null,
  add column ceo_reacted_at timestamptz;

create table public.messages (
  id bigint generated always as identity primary key,
  to_id uuid not null references public.profiles (id) on delete cascade,
  from_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('todo', 'note')),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  read_at timestamptz,   -- recipient saw the pop-up
  done_at timestamptz    -- recipient finished the to-do / dismissed the note
);
create index messages_to_open on public.messages (to_id, done_at, created_at desc);

-- Same model as every other table: the browser never reads tables directly; the server checks access.
alter table public.messages enable row level security;

-- ======== migrations/20261207000000_interns_avatars.sql ========
-- Interns, profile pictures, and a single-call clock.
-- Run after 20261206000000_ceo_feedback.sql.
-- Role checks below compare role::text so this whole file can run in one transaction
-- (Postgres won't let a new enum value be used as a literal in the same transaction that adds it).

-- 1. Interns: like employees — in a division, optionally in a team, they punch in and log tasks.
alter type public.app_role add value if not exists 'intern';

alter table public.profiles drop constraint profiles_division_ck;
alter table public.profiles add constraint profiles_division_ck
  check ((role::text in ('lead', 'employee', 'intern')) = (division is not null));
alter table public.profiles drop constraint profiles_team_ck;
alter table public.profiles add constraint profiles_team_ck
  check (team_id is null or role::text in ('employee', 'intern'));

create or replace function public.enforce_division() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'profiles' then
    if new.team_id is not null and not exists (select 1 from teams where id = new.team_id and division = new.division) then
      raise exception 'A team member can only join a team in their own division.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and exists (select 1 from teams where lead_id = new.id and (new.role::text <> 'lead' or division is distinct from new.division)) then
      raise exception 'Move this lead off their team before changing their role or division.' using errcode = 'P0001';
    end if;
  else
    if new.lead_id is not null and not exists (select 1 from profiles where id = new.lead_id and role::text = 'lead' and division = new.division) then
      raise exception 'A team lead must be a lead in the team''s division.' using errcode = 'P0001';
    end if;
    if tg_op = 'UPDATE' and new.division <> old.division and exists (select 1 from profiles where team_id = new.id) then
      raise exception 'Move the members out before changing the team''s division.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create or replace function public.punch(p_action text) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  d date := public.company_today();
  prof public.profiles;
  cur public.attendance;
begin
  select * into prof from public.profiles where id = uid;
  if prof.id is null or not prof.active or prof.role::text not in ('lead', 'employee', 'intern') then
    raise exception 'You do not have access to punch in.' using errcode = 'P0001';
  end if;

  select * into cur from public.attendance where user_id = uid and date = d;
  if cur.id is null then -- a shift that crossed midnight can still be closed
    select * into cur from public.attendance
      where user_id = uid and punch_out is null and punch_in > now() - interval '16 hours'
      order by punch_in desc limit 1;
  end if;

  if p_action = 'in' then
    if cur.id is not null and cur.punch_out is null then raise exception 'You are already punched in.' using errcode = 'P0001'; end if;
    if cur.id is not null then raise exception 'You have already punched in and out today.' using errcode = 'P0001'; end if;
    insert into public.attendance (user_id, date, punch_in) values (uid, d, now()) returning * into cur;
  elsif p_action = 'out' then
    if cur.id is null then raise exception 'You have not punched in yet.' using errcode = 'P0001'; end if;
    if cur.punch_out is not null then raise exception 'You have already punched out today.' using errcode = 'P0001'; end if;
    update public.attendance set punch_out = now() where id = cur.id and punch_out is null returning * into cur;
  else
    raise exception 'Unknown punch action.' using errcode = 'P0001';
  end if;
  return cur;
end $$;
revoke all on function public.punch(text) from public, anon;
grant execute on function public.punch(text) to authenticated;

-- 2. Profile pictures: a public bucket (images are small, resized in the browser). Only the server
--    (secret key) can write to it; no storage policies are added, so browsers can't upload directly.
alter table public.profiles add column if not exists avatar_url text check (avatar_url is null or char_length(avatar_url) <= 500);
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 1048576, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- 3. One round trip for "today" + timezone on every page.
create or replace function public.company_clock() returns json
language sql stable as $$ select json_build_object('today', public.company_today(), 'tz', public.company_tz()) $$;

-- ======== migrations/20261208000000_sprints.sql ========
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

-- ======== migrations/20261209000000_detailed_tasks.sql ========
-- Tasks become one detailed write-up per person per day (was many short one-liners).
alter table public.tasks drop constraint if exists tasks_title_check;
alter table public.tasks add constraint tasks_title_check check (char_length(title) between 1 and 5000);

-- One task per person per day. Days before this change keep the several short tasks they already have.
create unique index if not exists tasks_one_per_day on public.tasks (user_id, date) where date >= date '2026-12-08';

-- ======== migrations/20261210000000_lead_second_shift.sql ========
-- Team leads may punch in and out a second time on the same day (to finish work later).
-- The day keeps one row; the second shift is its own pair of times.
alter table public.attendance
  add column if not exists punch_in_2 timestamptz,
  add column if not exists punch_out_2 timestamptz;
alter table public.attendance drop constraint if exists attendance_second_shift_check;
alter table public.attendance add constraint attendance_second_shift_check check (
  (punch_in_2 is null or (punch_out is not null and punch_in_2 >= punch_out))
  and (punch_out_2 is null or (punch_in_2 is not null and punch_out_2 >= punch_in_2))
);

create or replace function public.punch(p_action text) returns public.attendance
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  d date := public.company_today();
  prof public.profiles;
  cur public.attendance;
begin
  select * into prof from public.profiles where id = uid;
  if prof.id is null or not prof.active or prof.role::text not in ('lead', 'employee', 'intern') then
    raise exception 'You do not have access to punch in.' using errcode = 'P0001';
  end if;

  select * into cur from public.attendance where user_id = uid and date = d;
  if cur.id is null then -- a shift that crossed midnight can still be closed
    select * into cur from public.attendance
      where user_id = uid
        and (punch_out is null or (punch_in_2 is not null and punch_out_2 is null))
        and coalesce(punch_in_2, punch_in) > now() - interval '16 hours'
      order by punch_in desc limit 1;
  end if;

  if p_action = 'in' then
    if cur.id is null then
      insert into public.attendance (user_id, date, punch_in) values (uid, d, now()) returning * into cur;
    elsif cur.punch_out is null or (cur.punch_in_2 is not null and cur.punch_out_2 is null) then
      raise exception 'You are already punched in.' using errcode = 'P0001';
    elsif prof.role::text = 'lead' and cur.punch_in_2 is null and cur.date = d then
      update public.attendance set punch_in_2 = now() where id = cur.id and punch_in_2 is null returning * into cur;
    elsif prof.role::text = 'lead' then
      raise exception 'You have already punched in and out twice today.' using errcode = 'P0001';
    else
      raise exception 'You have already punched in and out today.' using errcode = 'P0001';
    end if;
  elsif p_action = 'out' then
    if cur.id is null then
      raise exception 'You have not punched in yet.' using errcode = 'P0001';
    elsif cur.punch_out is null then
      update public.attendance set punch_out = now() where id = cur.id and punch_out is null returning * into cur;
    elsif cur.punch_in_2 is not null and cur.punch_out_2 is null then
      update public.attendance set punch_out_2 = now() where id = cur.id and punch_out_2 is null returning * into cur;
    else
      raise exception 'You have already punched out today.' using errcode = 'P0001';
    end if;
  else
    raise exception 'Unknown punch action.' using errcode = 'P0001';
  end if;
  return cur;
end $$;

-- ======== migrations/20261211000000_leave_corrections.sql ========
-- Leave, work from home and company holidays, so a day off is not counted as absent;
-- and punch corrections: a person asks for a missed punch-out (or a whole missed day), their lead, the CEO or the
-- super admin approves, and only then is attendance changed. Every step is written to the audit log by the app.

-- 1. Company holidays: nobody is absent on these days.
create table if not exists public.holidays (
  day date primary key,
  name text not null check (char_length(name) between 1 and 80),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- 2. Leave and WFH requests. Half day is a single day. A request spans at most 31 days.
create table if not exists public.leave_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('sick', 'casual', 'half', 'wfh')),
  starts_on date not null,
  ends_on date not null,
  reason text check (reason is null or char_length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on and ends_on - starts_on <= 30),
  check (kind <> 'half' or ends_on = starts_on)
);
create index if not exists leave_requests_user_dates on public.leave_requests (user_id, starts_on);
create index if not exists leave_requests_dates on public.leave_requests (starts_on, ends_on) where status = 'approved';
create index if not exists leave_requests_pending on public.leave_requests (created_at) where status = 'pending';

-- 3. Punch corrections. want_in is set only for a day with no punch at all; otherwise it closes the open shift.
create table if not exists public.corrections (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  date date not null,
  want_in timestamptz,
  want_out timestamptz not null,
  reason text not null check (char_length(reason) between 1 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  check (want_in is null or want_out > want_in)
);
create unique index if not exists corrections_one_open on public.corrections (user_id, date) where status = 'pending';
create index if not exists corrections_pending on public.corrections (created_at) where status = 'pending';

-- 4. A day changed by an approved correction is marked, so reports show it was corrected.
alter table public.attendance add column if not exists corrected_at timestamptz;

-- Only the server (service role) reads and writes these, after checking who is asking.
alter table public.holidays enable row level security;
alter table public.leave_requests enable row level security;
alter table public.corrections enable row level security;

-- ======== migrations/20261212000000_company_wfh_days.sql ========
-- Company work-from-home days. A company day is now a holiday (nobody is absent) or a WFH day (everyone counts as working
-- from home and punches in as usual; their own approved leave still wins). Days already set keep their meaning: holidays.
-- Until this runs the app reads every company day as a holiday and asks for this file when someone adds a WFH day.
alter table public.holidays add column if not exists kind text not null default 'holiday' check (kind in ('holiday', 'wfh'));

-- Supabase reloads the API's schema cache on its own after a change like this; this makes sure of it elsewhere.
notify pgrst, 'reload schema';

-- ======== migrations/20261213000000_client_portal.sql ========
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

-- ======== migrations/20261214000000_project_modules.sql ========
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

-- ======== migrations/20261215000000_bd_pipeline.sql ========
-- The Business Development pipeline: every deal BD is working, from first contact to won or lost, with each call, email,
-- meeting and note logged against it. BD members add deals and work their own; BD leads, the CEO and the super admin see and
-- edit every deal. A won deal can become a client project in one step (project_id).
-- Run after 20261214000000_project_modules.sql. Until it runs, the Pipeline tab asks for it.

create table public.bd_deals (
  id bigint generated always as identity primary key,
  company text not null check (char_length(company) between 1 and 80),
  contact text check (contact is null or char_length(contact) <= 120),        -- name, email or phone
  need text check (need is null or char_length(need) <= 500),                 -- what they want from White Matrix
  stage text not null default 'lead' check (stage in ('lead', 'contacted', 'meeting', 'proposal', 'negotiation', 'won', 'lost')),
  value integer check (value is null or value between 0 and 1000000000),      -- expected value in rupees
  owner_id uuid references public.profiles (id) on delete set null,
  next_step text check (next_step is null or char_length(next_step) <= 200),
  follow_up_on date,
  lost_reason text check (lost_reason is null or char_length(lost_reason) <= 300),
  closed_on date,                                                             -- the day it was won or lost
  project_id bigint references public.projects (id) on delete set null,       -- the client project a won deal became
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bd_deals_closed_ck check ((stage in ('won', 'lost')) = (closed_on is not null))
);
create index bd_deals_owner on public.bd_deals (owner_id);
create index bd_deals_open_follow_up on public.bd_deals (follow_up_on) where stage not in ('won', 'lost');

-- What happened on a deal: a call, an email, a meeting or a note, newest first.
create table public.bd_touches (
  id bigint generated always as identity primary key,
  deal_id bigint not null references public.bd_deals (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('call', 'email', 'meeting', 'note')),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index bd_touches_deal on public.bd_touches (deal_id, created_at desc);

-- Same model as every other table: the browser never reads tables directly; the server checks access.
alter table public.bd_deals enable row level security;
alter table public.bd_touches enable row level security;

notify pgrst, 'reload schema';

-- ======== 20261216000000_day_planner.sql ========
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

-- ======== check ========
-- The result should show: 20 tables, the holidays kind column, punch + company_clock functions, and the avatars bucket.
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename in ('profiles','teams','attendance','tasks','messages','projects','lead_projects','sprints','sprint_targets','holidays','leave_requests','corrections','clients','client_projects','client_requests','project_modules','project_members','project_notes','bd_deals','bd_touches','plan_blocks')) as tables_of_21,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'holidays' and column_name = 'kind') as holiday_kind_of_1,
  (select count(*) from pg_proc where proname in ('punch','company_clock')) as functions_of_2,
  (select count(*) from storage.buckets where id = 'avatars') as avatar_bucket_of_1;
