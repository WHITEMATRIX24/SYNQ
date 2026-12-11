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
