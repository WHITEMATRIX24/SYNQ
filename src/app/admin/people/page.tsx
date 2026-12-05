import type { Metadata } from 'next';
import { requireRole } from '@/lib/session';
import { directory } from '@/lib/data';
import { plural } from '@/lib/format';
import { Shell } from '@/components/shell';
import { PeopleManager } from '@/components/admin-ui';
import { PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'People' };

export default async function AdminPeoplePage({ searchParams }: PageProps<'/admin/people'>) {
  const me = await requireRole('superadmin');
  const { users, teams } = await directory();
  const q = (await searchParams).q;
  return (
    <Shell me={me} active="/admin/people">
      <PageHead back={{ href: '/admin', label: 'Control room' }} title="People" sub={`${plural(users.filter((u) => u.active).length, 'active account')}`} />
      <PeopleManager users={users} teams={teams} q={typeof q === 'string' ? q : ''} />
    </Shell>
  );
}
