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
