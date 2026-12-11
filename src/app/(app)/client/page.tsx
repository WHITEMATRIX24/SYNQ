import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getClient, getClock, getMe, homeFor } from '@/lib/session';
import { clientPortal } from '@/lib/data';
import { PortalHome, PortalSoon } from '@/components/client-portal';

export const metadata: Metadata = { title: 'Client portal' };

// The clients' home. Signed out, they go to the Client door on the sign-in page (/login/client).
export default async function ClientHomePage() {
  const me = await getMe();
  if (me) redirect(homeFor(me.role)); // staff have their own doors
  const client = await getClient();
  if (!client) redirect('/login/client');
  const { today } = await getClock();
  const portal = await clientPortal(client.id, today);
  return portal ? <PortalHome client={client} portal={portal} today={today} /> : <PortalSoon />;
}
