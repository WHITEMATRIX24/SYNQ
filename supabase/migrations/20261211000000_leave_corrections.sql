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
