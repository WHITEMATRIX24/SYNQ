import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getClock, requireRole } from '@/lib/session';
import { mondayOf, planner } from '@/lib/data';
import { addDays, fmtDateShort, isDate, isTechLead } from '@/lib/format';
import { WeekPlanner } from '@/components/planner-ui';
import { NavLink } from '@/components/nav-link';
import { Icon, PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Week planner' };

/** The tech leads' week planner: Monday to Saturday (Sunday is off) on one page, past weeks and weeks ahead.
 *  ?week= any day of the week to show; on a Sunday it opens on the week ahead. Only the lead sees their own plan. */
export default async function PlanPage({ searchParams }: PageProps<'/plan'>) {
  const me = await requireRole('lead');
  if (!isTechLead(me)) redirect('/team');
  const { today, tz } = await getClock();
  const q = (await searchParams).week;
  const thisMon = new Date(today + 'T12:00:00Z').getUTCDay() === 0 ? addDays(today, 1) : mondayOf(today);
  const mon = isDate(q) ? (new Date(q + 'T12:00:00Z').getUTCDay() === 0 ? addDays(q, 1) : mondayOf(q)) : thisMon;
  const data = await planner(me.id, mon);
  const week = (m: string) => (m === thisMon ? '/plan' : `/plan?week=${m}`);
  return (
    <>
      <PageHead title="Week planner" sub={mon === thisMon ? 'This week' : `Week of ${fmtDateShort(mon)}`}
        right={
          <span className="head-chips wkp-nav">
            {mon !== thisMon && <NavLink className="chip" href="/plan" scroll={false}>This week</NavLink>}
            <NavLink className="circle sm" href={week(addDays(mon, -7))} aria-label={`Week of ${fmtDateShort(addDays(mon, -7))}`} scroll={false}><Icon name="left" size={16} /></NavLink>
            <NavLink className="circle sm" href={week(addDays(mon, 7))} aria-label={`Week of ${fmtDateShort(addDays(mon, 7))}`} scroll={false}><Icon name="right" size={16} /></NavLink>
          </span>
        } />
      {data ? <WeekPlanner key={mon} data={data} mon={mon} today={today} tz={tz} /> : (
        <section className="card empty-card span-all">
          <h2>The week planner is almost ready</h2>
          <p className="muted">Run the migration <code>20261216000000_day_planner.sql</code> in Supabase, then plan your week here.</p>
        </section>
      )}
    </>
  );
}
