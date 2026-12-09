import type { Metadata } from 'next';
import { getClock, requireClient } from '@/lib/session';
import { clientPortal } from '@/lib/data';
import { PortalRequests, PortalSoon } from '@/components/client-portal';

export const metadata: Metadata = { title: 'Requests' };

export default async function ClientRequestsPage() {
  const client = await requireClient();
  const { today, tz } = await getClock();
  const portal = await clientPortal(client.id, today);
  return portal ? <PortalRequests portal={portal} today={today} tz={tz} /> : <PortalSoon />;
}
