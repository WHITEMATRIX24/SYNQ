import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getClock, requireRole } from '@/lib/session';
import { projectDesk, type ProjectDesk } from '@/lib/data';
import { kindLabel, modulesPercent, plural } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { ModulesEditor, NoteForm, TeamEditor } from '@/components/project-ui';
import { moduleTally, NotesThread } from '@/components/project';
import { PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Project' };

/** One project's modules, team and client messages: for its leads, the CEO and the super admin. Anyone else: not found. */
export default async function ProjectPage({ params }: PageProps<'/projects/[id]'>) {
  const me = await requireRole('superadmin', 'admin', 'lead');
  const [{ id }, { today, tz }] = await Promise.all([params, getClock()]);
  if (!/^\d{1,12}$/.test(id)) notFound();
  const desk = await projectDesk(Number(id), me);
  if (!desk) notFound();
  return <ProjectDeskView desk={desk} viewer={me} today={today} tz={tz} />;
}

/** /projects/[id]: a project's leads, the CEO and the super admin run its modules, team and client conversation. */
function ProjectDeskView({ desk, viewer, today, tz }: { desk: ProjectDesk; viewer: Profile; today: string; tz: string }) {
  const { project: p, modules, team, notes } = desk;
  const back = viewer.role === 'lead' ? { href: '/sprint', label: 'Incentive sprint' } : { href: '/sprints', label: 'Sprints' };
  const pick = (u: ProjectDesk['people'][number]) => ({ value: u.id, label: u.name, avatar: { name: u.name, src: u.avatar_url } });
  return (
    <>
      <PageHead back={back} title={p.name} sub={[kindLabel(p.kind), p.client, p.archived ? 'Archived' : null].filter(Boolean).join(' · ')}
        right={<span className="head-chips">{modules.length > 0 && <span className="chip solid">{modulesPercent(modules)}% built</span>}</span>} />
      {!desk.ready && (
        <section className="card empty-card span-all">
          <h2>Modules aren’t set up yet</h2>
          <p className="muted">Run the database migration 20261214000000_project_modules.sql. Then modules, the team and client messages appear here.</p>
        </section>
      )}
      <section className="card span-all">
        <div className="card-head"><h2>Modules</h2><span className="muted">{modules.length ? moduleTally(modules) : 'Split the project into parts the client can follow'}</span></div>
        <ModulesEditor projectId={p.id} modules={modules} today={today} disabled={!desk.ready} people={desk.people.map(pick)} />
      </section>
      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>Team</h2><span className="muted">{team.length ? plural(team.length, 'person') : 'Who works on it'}</span></div>
          <TeamEditor projectId={p.id} team={team} members={desk.members} disabled={!desk.ready}
            people={desk.people.filter((u) => !desk.leads.some((l) => l.id === u.id)).map(pick)} />
        </section>
        <section className="card">
          <div className="card-head"><h2>Client messages</h2><span className="muted">{desk.clients.length ? `With ${desk.clients.join(', ')}` : 'No client follows it yet'}</span></div>
          <NotesThread notes={notes} tz={tz} empty={desk.clients.length ? 'No messages yet. Anything you write here, the client reads on their portal.' : 'Once the CEO gives a client this project on the Clients tab, you can talk here.'} />
          {desk.clients.length > 0 && desk.ready && <NoteForm projectId={p.id} placeholder="Write to the client" />}
        </section>
      </div>
    </>
  );
}
