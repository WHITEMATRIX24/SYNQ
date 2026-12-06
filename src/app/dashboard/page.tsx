import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { companyOverview, leadsToRate, sprintBoard } from '@/lib/data';
import { isDate, isDivision, plural, sprintOf } from '@/lib/format';
import { Shell } from '@/components/shell';
import { OverviewView } from '@/components/overview';
import { RateQueue } from '@/components/client';
import { SprintPulse } from '@/components/sprint';
import { dayLabel } from '@/components/views';

export const metadata: Metadata = { title: 'Overview' };

export default async function DashboardPage({ searchParams }: PageProps<'/dashboard'>) {
  const me = await requireRole('admin');
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const q = sp.date;
  const div = isDivision(sp.div) ? sp.div : null;
  const date = isDate(q) && q <= today ? q : today;
  const [ov, queue, board] = await Promise.all([companyOverview(date, div), leadsToRate(today), sprintBoard(sprintOf(today).start)]);
  return (
    <Shell me={me} active="/dashboard">
      <OverviewView ov={ov} today={today} tz={tz} basePath="/dashboard" title="Management" viewer={me}>
        {board && <SprintPulse board={board} today={today} />}
        {/* the CEO rates the team leads; leads rate everyone else */}
        <section className="card span-all" id="leads-to-rate">
          <div className="card-head"><h2>Leads to rate</h2><span className="muted">{queue.length ? `${plural(queue.length, 'task')} · last 14 days` : 'All caught up'}</span></div>
          <RateQueue items={queue.map(({ task, who }) => ({ task, who, when: dayLabel(task.date, today) }))} />
        </section>
      </OverviewView>
    </Shell>
  );
}
