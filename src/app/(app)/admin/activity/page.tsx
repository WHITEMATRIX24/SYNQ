import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { auditLog } from '@/lib/data';
import { fmtStamp } from '@/lib/format';
import { Avatar, Icon, PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Activity log' };

const LABEL: Record<string, string> = {
  'user.create': 'Added person', 'user.update': 'Changed person', 'user.remove': 'Removed person', 'team.create': 'Created team', 'team.rename': 'Renamed team',
  'team.lead': 'Changed lead', 'team.delete': 'Deleted team', 'task.rate': 'Changed rating', 'task.delete': 'Deleted rated task',
  'password.change': 'Changed password', 'task.react': 'CEO reaction', 'message.send': 'Sent message', 'message.team': 'Messaged a team', 'user.avatar': 'Changed picture',
  'project.create': 'Added project', 'project.update': 'Changed project', 'sprint.submit': 'Submitted claim', 'sprint.withdraw': 'Withdrew claim', 'sprint.review': 'Reviewed claim',
  'leave.request': 'Asked for leave', 'leave.decide': 'Answered leave', 'leave.cancel': 'Cancelled leave', 'wfh.set': 'Set work from home', 'wfh.remove': 'Removed work from home',
  'correction.request': 'Asked for punch fix', 'correction.decide': 'Answered punch fix', 'correction.cancel': 'Cancelled punch fix',
  'clients.create': 'Added client', 'clients.update': 'Changed client', 'clients.projects': 'Changed client projects', 'clients.accept': 'Accepted project request',
  'clients.decline': 'Declined project request', 'client.request': 'Client asked for a project', 'client.withdraw': 'Client withdrew request', 'client.note': 'Client wrote on a project', 'client.approve': 'Client approved a module', 'bd.deal': 'Changed a deal', 'bd.project': 'Deal became a project', 'project.module': 'Changed project modules', 'project.team': 'Changed project team', 'project.note': 'Wrote to a client', 'client.password': 'Client changed password',
};

export default async function ActivityPage() {
  await requireRole('superadmin');
  const [{ tz }, log] = await Promise.all([getClock(), auditLog()]);
  return (
    <>
      <PageHead back={{ href: '/admin', label: 'Control room' }} title="Activity" sub="The latest 300 changes to people, teams, ratings, incentive claims and clients"
        right={<a className="pill dark" href="/api/backup" download title="Every table as JSON. The free Supabase plan has no downloadable backups, so save one weekly.">
          <span className="circle xs light"><Icon name="download" size={14} /></span>Download backup</a>} />
      <section className="card span-all">
        {log.length ? (
          <ol className="pill-list log">
            {log.map((e) => { const who = e.actor?.name ?? (e.action.startsWith('client.') ? 'Client' : 'Removed user'); return (
              <li key={e.id}>
                <Avatar name={e.actor?.name ?? who} size={32} />
                <span><b>{LABEL[e.action] ?? e.action}</b><span>{e.detail}</span></span>
                <span className="muted log-meta">{who} · {fmtStamp(e.at, tz)}</span>
              </li>
            ); })}
          </ol>
        ) : <p className="empty">Nothing yet. Changes made by the super admin and leads show up here.</p>}
      </section>
    </>
  );
}
