import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getClock, requireRole } from '@/lib/session';
import { leadSprint, profileById } from '@/lib/data';
import { pickSprint, sprintOf } from '@/lib/format';
import { Shell } from '@/components/shell';
import { SprintSetup, SprintView } from '@/components/sprint';
import { withQuery } from '@/components/views';

export const metadata: Metadata = { title: 'Incentive sprint' };

/** One lead's sprint as the CEO and the super admin see it, with the review panel. */
export default async function LeadSprintPage({ params, searchParams }: PageProps<'/sprints/[id]'>) {
  const me = await requireRole('admin', 'superadmin');
  const { id } = await params;
  const { today, tz } = await getClock();
  const start = pickSprint((await searchParams).s, today);
  const lead = /^[0-9a-f-]{36}$/i.test(id) ? await profileById(id) : null;
  // Claims belong to leads; someone who has since moved to another role can still have claims to review.
  if (!lead || lead.role === 'admin' || lead.role === 'superadmin') notFound();
  const data = await leadSprint(lead.id, start);
  const back = { href: withQuery('/sprints', { s: start === sprintOf(today).start ? null : start }), label: 'Incentive sprints' };
  return (
    <Shell me={me} active="/sprints">
      {data ? <SprintView data={data} lead={lead} start={start} today={today} tz={tz} mode="review" path={`/sprints/${lead.id}`} back={back} />
        : <SprintSetup title={lead.name} back={back} />}
    </Shell>
  );
}
