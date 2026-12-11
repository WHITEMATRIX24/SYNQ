import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { leaveDesk } from '@/lib/data';
import { CalendarView, LeaveSetup } from '@/components/leave';

export const metadata: Metadata = { title: 'Calendar' };

/** The month for everybody: holidays, who is on leave or working from home; tap a day for its details. */
export default async function CalendarPage({ searchParams }: PageProps<'/calendar'>) {
  const me = await requireRole('superadmin', 'admin', 'lead', 'employee', 'intern');
  const { today } = await getClock();
  const m = (await searchParams).m;
  const month = typeof m === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : today.slice(0, 7);
  const desk = await leaveDesk(me, today, month);
  if (!desk) return <LeaveSetup />;
  return <CalendarView desk={desk} me={me} today={today} month={month} />;
}
