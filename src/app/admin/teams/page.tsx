import type { Metadata } from 'next';
import { requireRole } from '@/lib/session';
import { directory } from '@/lib/data';
import { plural } from '@/lib/format';
import { Shell } from '@/components/shell';
import { TeamsManager } from '@/components/admin-ui';
import { PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Teams' };

export default async function TeamsPage() {
  const me = await requireRole('superadmin');
  const { users, teams } = await directory();
  const loose = users.filter((u) => u.active && (u.role === 'employee' || u.role === 'intern') && !u.team_id).length;
  return (
    <Shell me={me} active="/admin/teams">
      <PageHead back={{ href: '/admin', label: 'Control room' }} title="Teams" sub={`${plural(teams.length, 'team')}${loose ? ` · ${plural(loose, 'member')} without a team` : ''}`} />
      <TeamsManager teams={teams} users={users} />
    </Shell>
  );
}
