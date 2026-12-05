// Unseen CEO messages for the signed-in lead or employee. Polled by the pop-up notifier.
import { getMe } from '@/lib/session';
import { openMessages } from '@/lib/data';
import { isWorkerRole } from '@/lib/format';

export async function GET() {
  const me = await getMe();
  if (!me || !isWorkerRole(me.role)) return Response.json([], { status: 401 });
  const unseen = (await openMessages(me.id)).filter((m) => !m.read_at);
  return Response.json(unseen, { headers: { 'Cache-Control': 'no-store' } });
}
