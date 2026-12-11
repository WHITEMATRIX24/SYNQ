import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { leaveDesk, profileById, teamById } from '@/lib/data';
import { firstName } from '@/lib/format';
import { LeaveSetup, LeaveView } from '@/components/leave';

export const metadata: Metadata = { title: 'Leave' };

/** Leave, work from home and punch corrections, for everybody: what each person sees follows their role. The month is on /calendar. */
export default async function LeavePage({ searchParams }: PageProps<'/leave'>) {
  const me = await requireRole('superadmin', 'admin', 'lead', 'employee', 'intern');
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const fix = typeof sp.fix === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.fix) ? sp.fix : null;
  // the team's lead loads right after the team, alongside the desk
  const lead$ = (me.role !== 'lead' && me.team_id ? teamById(me.team_id) : Promise.resolve(null)).then((t) => (t?.lead_id ? profileById(t.lead_id) : null));
  const [desk, lead] = await Promise.all([leaveDesk(me, today, today.slice(0, 7)), lead$]);
  if (!desk) return <LeaveSetup />;
  return <LeaveView desk={desk} me={me} today={today} tz={tz} fix={fix} approver={lead ? `${firstName(lead.name)}, your team lead,` : 'The CEO'} />;
}
