import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { companyOverview } from '@/lib/data';
import { isDate, isDivision } from '@/lib/format';
import { Shell } from '@/components/shell';
import { OverviewView } from '@/components/overview';

export const metadata: Metadata = { title: 'Overview' };

export default async function DashboardPage({ searchParams }: PageProps<'/dashboard'>) {
  const me = await requireRole('admin');
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const q = sp.date;
  const div = isDivision(sp.div) ? sp.div : null;
  const date = isDate(q) && q <= today ? q : today;
  const ov = await companyOverview(date, div);
  return (
    <Shell me={me} active="/dashboard">
      <OverviewView ov={ov} today={today} tz={tz} basePath="/dashboard" title="Management" viewer={me} />
    </Shell>
  );
}
