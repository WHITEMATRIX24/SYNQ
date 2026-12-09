import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { clientsDesk } from '@/lib/data';
import { plural } from '@/lib/format';
import { ClientsManager } from '@/components/clients-admin';
import { PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Clients' };

/** The CEO and the super admin: client sign-ins, the projects each client follows, and what clients ask for. */
export default async function ClientsPage() {
  await requireRole('superadmin', 'admin');
  const [desk, { tz }] = await Promise.all([clientsDesk(), getClock()]);
  if (!desk) {
    return (
      <>
        <PageHead title="Clients" sub="Not set up yet" />
        <section className="card empty-card span-all">
          <h2>The client portal is almost ready</h2>
          <p className="muted">The database needs one more step: run <code>supabase/migrations/20261213000000_client_portal.sql</code> once in the Supabase SQL editor, then reload this page.</p>
        </section>
      </>
    );
  }
  const active = desk.clients.filter((c) => c.active).length;
  return (
    <>
      <PageHead title="Clients" sub={`${plural(active, 'active client')} · they sign in with Client on the sign-in page`} />
      <ClientsManager desk={desk} tz={tz} />
    </>
  );
}
