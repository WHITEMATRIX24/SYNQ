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
