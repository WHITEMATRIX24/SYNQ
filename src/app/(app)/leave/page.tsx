import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { leaveDesk, profileById, teamById } from '@/lib/data';
import { firstName } from '@/lib/format';
import { LeaveSetup, LeaveView } from '@/components/leave';

export const metadata: Metadata = { title: 'Leave' };

/** Leave, work from home, company holidays and punch corrections, for everybody: what each person sees follows their role. */
export default async function LeavePage({ searchParams }: PageProps<'/leave'>) {
  const me = await requireRole('superadmin', 'admin', 'lead', 'employee', 'intern');
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const month = typeof sp.m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.m) ? sp.m : today.slice(0, 7);
  const fix = typeof sp.fix === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.fix) ? sp.fix : null;
  // the team's lead loads right after the team, alongside the desk
  const lead$ = (me.role !== 'lead' && me.team_id ? teamById(me.team_id) : Promise.resolve(null)).then((t) => (t?.lead_id ? profileById(t.lead_id) : null));
  const [desk, lead] = await Promise.all([leaveDesk(me, today, month), lead$]);
  if (!desk) return <LeaveSetup />;
  return <LeaveView desk={desk} me={me} today={today} tz={tz} month={month} fix={fix} approver={lead ? `${firstName(lead.name)}, your team lead,` : 'The CEO'} />;
}
