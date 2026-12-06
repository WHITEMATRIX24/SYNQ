import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { sprintBoard } from '@/lib/data';
import { pickSprint } from '@/lib/format';
import { Shell } from '@/components/shell';
import { SprintBoardView, SprintSetup } from '@/components/sprint';

export const metadata: Metadata = { title: 'Incentive sprints' };

/** Every lead's incentive sprint, the claims waiting for review and the company's projects. The CEO and the super admin. */
export default async function SprintsPage({ searchParams }: PageProps<'/sprints'>) {
  const me = await requireRole('admin', 'superadmin');
  const { today, tz } = await getClock();
  const start = pickSprint((await searchParams).s, today);
  const board = await sprintBoard(start);
  return (
    <Shell me={me} active="/sprints">
      {board ? <SprintBoardView board={board} start={start} today={today} tz={tz} viewer={me} />
        : <SprintSetup title="Incentive sprints" />}
    </Shell>
  );
}
