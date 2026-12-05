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
