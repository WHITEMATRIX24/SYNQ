import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getClient, getClock, getMe, homeFor } from '@/lib/session';
import { clientPortal } from '@/lib/data';
import { PortalHome, PortalSoon } from '@/components/client-portal';
import { AuthScreen } from '@/components/setup';

export const metadata: Metadata = { title: 'Client portal' };

// /client is both the clients' sign-in page and their home, the way /admin is for the super admin.
export default async function ClientHomePage() {
  const me = await getMe();
  if (me) redirect(homeFor(me.role)); // staff have their own doors
  const client = await getClient();
  if (!client) return <AuthScreen area="client" title="Client portal" sub="Follow your projects with White Matrix. Sign in with the account you were given." help="your White Matrix contact" />;
  const { today } = await getClock();
  const portal = await clientPortal(client.id, today);
  return portal ? <PortalHome client={client} portal={portal} /> : <PortalSoon />;
}
