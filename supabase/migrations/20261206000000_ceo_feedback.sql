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
