import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getClock, getMe, homeFor } from '@/lib/session';
import { bizSummary, companyOverview, pendingFor } from '@/lib/data';
import { isDate, isDivision } from '@/lib/format';
import { OverviewView } from '@/components/overview';
import { AuthScreen } from '@/components/setup';
import { BizRow } from '@/components/biz';

export const metadata: Metadata = { title: 'Super admin' };

// /admin is both the super admin's sign-in page and their home.
export default async function AdminPage({ searchParams }: PageProps<'/admin'>) {
  const clock = getClock(); // alongside the sign-in check
  clock.catch(() => {});
  const me = await getMe();
  if (!me) return <AuthScreen title="Super admin" sub="Restricted area. Sign in with the super admin account." />;
  if (me.role !== 'superadmin') redirect(homeFor(me.role));
  const { today, tz } = await clock;
  const sp = await searchParams;
  const q = sp.date;
  const div = isDivision(sp.div) ? sp.div : null;
  const date = isDate(q) && q <= today ? q : today;
  const [ov, pending, biz] = await Promise.all([companyOverview(date, div), pendingFor(me), bizSummary(today)]);
  return (
    <>
      <OverviewView ov={ov} today={today} tz={tz} basePath="/admin" title="Control room" viewer={me} pending={pending}>
        <BizRow biz={biz} today={today} />
      </OverviewView>
    </>
  );
}
