-- Company work-from-home days. A company day is now a holiday (nobody is absent) or a WFH day (everyone counts as working
-- from home and punches in as usual; their own approved leave still wins). Days already set keep their meaning: holidays.
-- Until this runs the app reads every company day as a holiday and asks for this file when someone adds a WFH day.
alter table public.holidays add column if not exists kind text not null default 'holiday' check (kind in ('holiday', 'wfh'));

-- Supabase reloads the API's schema cache on its own after a change like this; this makes sure of it elsewhere.
notify pgrst, 'reload schema';
