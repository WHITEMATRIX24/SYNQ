import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { auditLog } from '@/lib/data';
import { fmtStamp } from '@/lib/format';
import { Shell } from '@/components/shell';
import { Avatar, Icon, PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Activity log' };

const LABEL: Record<string, string> = {
  'user.create': 'Added person', 'user.update': 'Changed person', 'team.create': 'Created team', 'team.rename': 'Renamed team',
  'team.lead': 'Changed lead', 'team.delete': 'Deleted team', 'task.rate': 'Changed rating', 'task.delete': 'Deleted rated task',
  'password.change': 'Changed password', 'task.react': 'CEO reaction', 'message.send': 'Sent message', 'message.team': 'Messaged a team', 'user.avatar': 'Changed picture',
  'project.create': 'Added project', 'project.update': 'Changed project', 'sprint.submit': 'Submitted claim', 'sprint.withdraw': 'Withdrew claim', 'sprint.review': 'Reviewed claim',
};

export default async function ActivityPage() {
  const me = await requireRole('superadmin');
  const [{ tz }, log] = await Promise.all([getClock(), auditLog()]);
  return (
    <Shell me={me} active="/admin/activity">
      <PageHead back={{ href: '/admin', label: 'Control room' }} title="Activity" sub="The latest 300 changes to people, teams, ratings and incentive claims"
        right={<a className="pill dark" href="/api/backup" download title="Every table as JSON. The free Supabase plan has no downloadable backups, so save one weekly.">
          <span className="circle xs light"><Icon name="download" size={14} /></span>Download backup</a>} />
      <section className="card span-all">
        {log.length ? (
          <ol className="pill-list log">
            {log.map((e) => (
              <li key={e.id}>
                <Avatar name={e.actor?.name ?? '?'} size={32} />
                <span><b>{LABEL[e.action] ?? e.action}</b><span>{e.detail}</span></span>
                <span className="muted log-meta">{e.actor?.name ?? 'Removed user'} · {fmtStamp(e.at, tz)}</span>
              </li>
            ))}
          </ol>
        ) : <p className="empty">Nothing yet. Changes made by the super admin and leads show up here.</p>}
      </section>
    </Shell>
  );
}
