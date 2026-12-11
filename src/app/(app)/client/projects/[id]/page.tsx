import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getClock, requireClient } from '@/lib/session';
import { clientPortal } from '@/lib/data';
import { PortalProjectView } from '@/components/client-portal';

export const metadata: Metadata = { title: 'Project' };

/** One of the client's projects; any other id, including a project they no longer follow, is not found. */
export default async function ClientProjectPage({ params }: PageProps<'/client/projects/[id]'>) {
  const client = await requireClient();
  const [{ id }, { today, tz }] = await Promise.all([params, getClock()]);
  const portal = await clientPortal(client.id, today);
  const p = portal?.projects.find((x) => String(x.id) === id);
  if (!portal || !p) notFound();
  return <PortalProjectView p={p} sprints={portal.sprints} today={today} tz={tz} />;
}
