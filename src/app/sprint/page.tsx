import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { leadSprint } from '@/lib/data';
import { pickSprint } from '@/lib/format';
import { Shell } from '@/components/shell';
import { SprintSetup, SprintView } from '@/components/sprint';

export const metadata: Metadata = { title: 'Incentive sprint' };

/** A team lead's own incentive sprint: their projects, targets, KPIs and claim. Leads only. */
export default async function SprintPage({ searchParams }: PageProps<'/sprint'>) {
  const me = await requireRole('lead');
  const { today, tz } = await getClock();
  const start = pickSprint((await searchParams).s, today);
  const data = await leadSprint(me.id, start);
  return (
    <Shell me={me} active="/sprint">
      {data ? <SprintView data={data} lead={me} start={start} today={today} tz={tz} mode="lead" path="/sprint" />
        : <SprintSetup title="Incentive sprint" />}
    </Shell>
  );
}
