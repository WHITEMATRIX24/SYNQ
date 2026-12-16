import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getClock, requireRole } from '@/lib/session';
import { leadProjectProgress, projectDesk, workerProjectDesk, type LeadProjectProgress, type ProjectDesk } from '@/lib/data';
import { TeamProjectProgress } from '@/components/team-progress';
import { WorkDataRefresh } from '@/components/client-portal-ui';
import { kindLabel, modulesPercent, plural } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { ModulesEditor, MyModules, NoteForm, ProjectLeadEditor, TeamEditor } from '@/components/project-ui';
import { WorkReportForm } from '@/components/project-work-ui';
import { moduleTally, NotesThread } from '@/components/project';
import { PageHead } from '@/components/views';

export const metadata: Metadata = { title: 'Project' };

/** One project's modules, team and client messages: for its leads, the CEO and the super admin. Anyone else: not found. */
export default async function ProjectPage({ params }: PageProps<'/projects/[id]'>) {
  const me = await requireRole('superadmin', 'admin', 'lead', 'employee', 'intern');
  const [{ id }, { today, tz }] = await Promise.all([params, getClock()]);
  if (!/^\d{1,12}$/.test(id)) notFound();
  if (me.role === 'employee' || me.role === 'intern') {
    const desk = await workerProjectDesk(Number(id), me);
    if (!desk) notFound();
    return <>
      <WorkDataRefresh />
      <PageHead back={{ href: '/today', label: 'Today' }} title={desk.project.name} sub="Your assigned tasks and work updates" />
      <MyModules modules={desk.modules.map((module) => ({ ...module, project: desk.project }))} today={today} />
      {desk.ready && <section className="card span-all"><div className="card-head"><h2>Record work</h2><span className="muted">Your lead and client can see project updates</span></div>
        <WorkReportForm projectId={desk.project.id} modules={desk.modules} phases={desk.phases} />
      </section>}
      <section className="card span-all"><div className="card-head"><h2>My work history</h2></div>
        <NotesThread notes={desk.notes} tz={tz} empty="Your saved work updates appear here." />
      </section>
    </>;
  }
  const [desk, progress] = await Promise.all([projectDesk(Number(id), me), leadProjectProgress(me, today, Number(id))]);
  if (!desk) notFound();
  return <ProjectDeskView desk={desk} progress={progress} viewer={me} today={today} tz={tz} />;
}

/** /projects/[id]: a project's leads, the CEO and the super admin run its modules, team and client conversation. */
function ProjectDeskView({ desk, progress, viewer, today, tz }: { desk: ProjectDesk; progress: LeadProjectProgress | null; viewer: Profile; today: string; tz: string }) {
  const { project: p, modules, team, notes } = desk;
  const back = viewer.role === 'lead' ? { href: '/sprint', label: 'Incentive sprint' } : { href: '/sprints', label: 'Sprints' };
  const pick = (u: ProjectDesk['people'][number]) => ({ value: u.id, label: u.name, avatar: { name: u.name, src: u.avatar_url } });
  return (
    <>
      <WorkDataRefresh />
      <PageHead back={back} title={p.name} sub={[kindLabel(p.kind), p.client, p.archived ? 'Archived' : null].filter(Boolean).join(' · ')}
        right={<span className="head-chips">{modules.length > 0 && <span className="chip solid">{modulesPercent(modules)}% built</span>}</span>} />
      {!desk.ready && (
        <section className="card empty-card span-all">
          <h2>Modules aren’t set up yet</h2>
          <p className="muted">Run the database migration 20261214000000_project_modules.sql. Then modules, the team and client messages appear here.</p>
        </section>
      )}
      {(viewer.role === 'admin' || viewer.role === 'superadmin') && (
        <section className="card span-all">
          <div className="card-head"><h2>Team lead assignment</h2><span className="muted">Leads plan the work; clients follow their progress</span></div>
          <ProjectLeadEditor projectId={p.id} leads={desk.leads} people={desk.people.filter((u) => u.role === 'lead').map(pick)} disabled={p.archived} />
        </section>
      )}
      <TeamProjectProgress progress={progress} today={today} tz={tz} />
      <section className="card span-all">
        <div className="card-head"><h2>Tasks &amp; assignments</h2><span className="muted">{modules.length ? moduleTally(modules) : 'Add work and choose who is responsible'}</span></div>
        <ModulesEditor projectId={p.id} modules={modules} today={today} disabled={!desk.ready || p.archived} people={desk.people.map(pick)} />
      </section>
      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>Team</h2><span className="muted">{team.length ? plural(team.length, 'person') : 'Who works on it'}</span></div>
          <TeamEditor projectId={p.id} team={team} members={desk.members} disabled={!desk.ready}
            people={desk.people.filter((u) => !desk.leads.some((l) => l.id === u.id)).map(pick)} />
        </section>
        <section className="card">
          <div className="card-head"><h2>Team updates &amp; client messages</h2><span className="muted">{desk.clients.length ? `With ${desk.clients.join(', ')}` : 'Team work updates appear here'}</span></div>
          <NotesThread notes={notes} tz={tz} empty={desk.clients.length ? 'No messages yet. Anything you write here, the client reads on their portal.' : 'Once the CEO gives a client this project on the Clients tab, you can talk here.'} />
          {desk.clients.length > 0 && desk.ready && <NoteForm projectId={p.id} placeholder="Write to the client" />}
        </section>
      </div>
    </>
  );
}
