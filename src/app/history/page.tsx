import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { personHistory } from '@/lib/data';
import { Shell } from '@/components/shell';
import { HistoryView, RANGES, pickRange } from '@/components/history';

export const metadata: Metadata = { title: 'My history' };

export default async function HistoryPage({ searchParams }: PageProps<'/history'>) {
  const me = await requireRole('lead', 'employee', 'intern');
  const { today, tz } = await getClock();
  const range = pickRange((await searchParams).days);
  const h = await personHistory(me.id, today, RANGES[range]);
  return (
    <Shell me={me} active="/history">
      <HistoryView h={h!} today={today} tz={tz} range={range} basePath="/history" title="My history" />
    </Shell>
  );
}
