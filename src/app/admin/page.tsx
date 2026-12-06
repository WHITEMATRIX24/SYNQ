import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getClock, getMe, homeFor } from '@/lib/session';
import { companyOverview, sprintBoard } from '@/lib/data';
import { isDate, isDivision, sprintOf } from '@/lib/format';
import { Shell } from '@/components/shell';
import { OverviewView } from '@/components/overview';
import { AuthScreen } from '@/components/setup';
import { SprintPulse } from '@/components/sprint';

export const metadata: Metadata = { title: 'Super admin' };

// /admin is both the super admin's sign-in page and their home.
export default async function AdminPage({ searchParams }: PageProps<'/admin'>) {
  const me = await getMe();
  if (!me) return <AuthScreen title="Super admin" sub="Restricted area. Sign in with the super admin account." area="admin" />;
  if (me.role !== 'superadmin') redirect(homeFor(me.role));
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const q = sp.date;
  const div = isDivision(sp.div) ? sp.div : null;
  const date = isDate(q) && q <= today ? q : today;
  const [ov, board] = await Promise.all([companyOverview(date, div), sprintBoard(sprintOf(today).start)]);
  return (
    <Shell me={me} active="/admin">
      <OverviewView ov={ov} today={today} tz={tz} basePath="/admin" title="Control room" viewer={me}>
        {board && <SprintPulse board={board} today={today} />}
      </OverviewView>
    </Shell>
  );
}
