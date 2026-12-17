// The client portal: the app's own frame with a client's two tabs, and the pages that show a client their projects.
// Stages and deliveries come from the leads' sprint targets, modules and the team from the project page (clientPortal in
// lib/data.ts): never evidence, claims or money.
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import type { ClientPortal, PlannedItem, PortalProject } from '@/lib/data';
import { deliverableLabel, firstName, fmtDateShort, fmtStamp, plural, sprintRange, stageLabel, type ProjectStages } from '@/lib/format';
import type { ClientAccount, ProjectRequest, ProjectRequestStatus } from '@/lib/types';
import { Arrival, RefreshOnReturn, RememberHome, Settings, ThemeToggle } from './client';
import { WorkDataRefresh, RequestForm, WithdrawRequest } from './client-portal-ui';
import { NotesThread, TeamList } from './project';
import { NoteForm } from './project-ui';
import { PageSwap, SideNav, type NavItem } from './shell-nav';
import { Avatar, Backdrop, Icon, PageHead, Progress } from './views';
import { PoweredBy, SynqMark } from './brand';
import { projectWork } from '@/lib/project-work';
import { isPhase } from '@/lib/project-assignment';

export const CLIENT_NAV: NavItem[] = [
  { href: '/client', label: 'Projects', icon: 'grid' },
  { href: '/client/requests', label: 'Requests', icon: 'send' },
];

/** A signed-in client's frame, rendered once by the (app) layout like the staff Shell: same rail, top bar and page swap. */
export function ClientShell({ client, children }: { client: ClientAccount; children: ReactNode }) {
  return (
    <>
      <Backdrop />
      <div className="frame">
        <aside className="side">
          <Link href="/client" className="side-brand" aria-label="Synq home">
            <span className="logo"><SynqMark size={32} /></span><span className="side-word" aria-hidden="true">synq</span>
          </Link>
          <SideNav items={CLIENT_NAV}>
            <Settings userId={client.id} name={client.name} role={`Client · ${client.company}`} username={client.username} avatar={null} pictures={false} />
          </SideNav>
        </aside>

        <main className="main">
          <header className="top">
            <div className="top-left">
              <Link className="pill dark" href="/client/requests"><span className="circle xs light"><Icon name="plus" size={14} /></span>Request a project</Link>
            </div>
            <div className="top-right">
              <span className="who"><b>{client.name}</b><span>{client.company}</span></span>
              <ThemeToggle />
              <Avatar name={client.name} size={44} />
            </div>
          </header>
          <PageSwap items={CLIENT_NAV}>{children}</PageSwap>
          <footer className="app-foot"><PoweredBy /></footer>
        </main>
      </div>
      <Arrival />
      <RefreshOnReturn />
      <RememberHome to="/client" />
    </>
  );
}

/** Only if a signed-in client's portal can't be read, e.g. its tables were dropped: a calm card instead of an error. */
export function PortalSoon() {
  return (
    <section className="card empty-card span-all">
      <h2>Your portal is being set up</h2>
      <p className="muted">Check back in a little while, or ask your White Matrix contact.</p>
    </section>
  );
}

/** "Asha", "Asha and Rahul", "Asha, Rahul and 2 more". */
const names = (list: { name: string }[]) => {
  const n = list.map((l) => firstName(l.name));
  return n.length <= 2 ? n.join(' and ') : `${n.slice(0, 2).join(', ')} and ${n.length - 2} more`;
};

/** Where a project stands: the stages in order, each ticked with the day it was reached, the current one ringed. */
export function StageTrack({ stages, small = false, active = false }: { stages: ProjectStages; small?: boolean; active?: boolean }) {
  return (
    <ol className={`stage-track${small ? ' sm' : ''}`} aria-label="Project stages">
      {stages.steps.map((s, i) => (
        <li key={s.stage} className={`stage ${s.state}`} style={{ '--i': i } as CSSProperties} aria-current={s.state === 'now' ? 'step' : undefined}>
          <span className="stage-dot" aria-hidden="true">{s.state === 'done' ? <Icon name="check" size={small ? 12 : 15} /> : i + 1}</span>
          <b>{stageLabel(s.stage)}</b>
          {small
            ? <span className="sr-only">{s.state === 'done' ? 'reached' : s.state === 'now' ? 'current stage' : 'not yet'}</span>
            : <span className="stage-on">{s.on ? fmtDateShort(s.on) : s.state === 'done' ? 'Done' : s.state === 'now' ? (active ? 'In progress' : 'Next') : ''}</span>}
        </li>
      ))}
    </ol>
  );
}

/** The stage a project is at: teal while work goes on, blue once it is live. */
function Leads({ p, size = 28 }: { p: PortalProject; size?: number }) {
  return (
    <span className="stack" aria-hidden="true">
      {p.leads.slice(0, 4).map((l) => <Avatar key={l.name} name={l.name} src={l.avatar_url} size={size} ring />)}
    </span>
  );
}

function ProjectCard({ p }: { p: PortalProject }) {
  const work = projectWork(p.modules, p.targets);
  const percent = p.modules.some((m) => m.owner && !isPhase(m.name)) ? work.percent : 0;
  const last = p.delivered[0];
  const next = p.planned.now[0] ?? p.planned.next[0];
  return (
    <Link href={`/client/projects/${p.id}`} className="card div-card portal-card">
      <div className="card-head">
        <h2>{p.name}</h2>
        <span className="circle sm"><Icon name="arrow" size={15} /></span>
      </div>
      <div className="portal-score">
        <span className="big-num">{percent}<span className="big-unit">%</span></span>
      </div>
      <Progress value={percent / 100} label={`${p.name}: ${percent}% complete`} />
      <div className="portal-foot">
        {p.leads.length ? <span className="portal-leads"><Leads p={p} /><span>Team lead: {names(p.leads)}</span></span> : <span className="muted">Team lead awaiting assignment</span>}
        {last ? <span className="portal-line"><small>Latest</small><span>{last.title}</span><em>{fmtDateShort(last.done_on)}</em></span>
          : next ? <span className="portal-line"><small>Next</small><span>{next.title}</span></span> : null}
      </div>
    </Link>
  );
}

/** /client: the client's home. A count of their projects, the latest delivery, what this sprint holds, then each project. */
export function PortalHome({ client, portal, today }: { client: ClientAccount; portal: ClientPortal; today: string }) {
  const { projects, requests, sprints } = portal;
  const live = projects.filter((p) => !p.stages.current).length;
  const latest = projects.flatMap((p) => p.delivered.map((d) => ({ ...d, project: p.name })))
    .sort((a, b) => b.done_on.localeCompare(a.done_on) || b.id - a.id)[0];
  const planned = projects.reduce((n, p) => n + p.planned.now.length, 0);
  const waiting = requests.filter((r) => r.status === 'waiting').length;
  return (
    <>
      <PageHead title={client.company} sub={`Hi ${firstName(client.name)}, here is where your projects with White Matrix stand`}
        right={<span className="head-chips">
          {projects.length > 0 && <span className="chip solid">{plural(projects.length, 'project')}</span>}
          {waiting > 0 && <Link className="chip live" href="/client/requests">{plural(waiting, 'request')} waiting</Link>}
        </span>} />
      {projects.length ? (
        <>
          <div className="grid3">
            <section className="card ink">
              <div className="card-head"><h2>Your projects</h2><Icon name="grid" size={18} /></div>
              <span className="big-num">{projects.length}</span>
              <div className="hero-foot">
                <span><b>{live}</b><span>live</span></span>
                <span><b>{projects.length - live}</b><span>in progress</span></span>
              </div>
            </section>
            <section className="card">
              <div className="card-head"><h2>Latest delivery</h2><Icon name="check" size={18} /></div>
              {latest ? (
                <div className="portal-latest">
                  <b>{latest.title}</b>
                  <span className="muted">{latest.project} · {fmtDateShort(latest.done_on)}</span>
                  <span className="chip">{deliverableLabel(latest.milestone)}</span>
                </div>
              ) : <p className="empty sm">Nothing delivered yet. Each delivery shows up here the day it’s done.</p>}
            </section>
            <section className="card">
              <div className="card-head"><h2>This sprint</h2><span className="muted">{sprintRange(sprints.now)}</span></div>
              <span className="big-num">{planned}</span>
              <span className="muted">{planned === 1 ? 'item' : 'items'} planned across your projects</span>
            </section>
          </div>
          <div className="grid-div">{projects.map((p) => <ProjectCard key={p.id} p={p} />)}</div>
        </>
      ) : (
        <section className="card empty-card span-all">
          <span className="circle"><Icon name="grid" size={20} /></span>
          <h2>No projects yet</h2>
          <p className="muted">When White Matrix adds a project for {client.company}, its stages and progress show up here. Need something new?</p>
          <Link className="btn dark" href="/client/requests"><Icon name="plus" size={16} />Request a project</Link>
        </section>
      )}
    </>
  );
}

const SHOWN = 12; // deliveries listed before "show earlier"
function Delivery({ d }: { d: PortalProject['delivered'][number] }) {
  return (
    <li>
      <span className="tick on" aria-hidden="true"><Icon name="check" size={14} /></span>
      <span className="proj-name"><b>{d.title}</b><span>{fmtDateShort(d.done_on)}</span></span>
      <span className="chip">{deliverableLabel(d.milestone)}</span>
    </li>
  );
}
function Plan({ title, start, items }: { title: string; start: string; items: PlannedItem[] }) {
  return (
    <div className="plan-group">
      <span className="team-label">{title.toUpperCase()} · {sprintRange(start).toUpperCase()}</span>
      {items.length ? (
        <ul className="proj-list">
          {items.map((t) => (
            <li key={t.id}>
              <span className="tick" aria-hidden="true" />
              <span className="proj-name"><b>{t.title}</b></span>
              <span className="chip">{deliverableLabel(t.milestone)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="empty sm">Nothing planned yet.</p>}
    </div>
  );
}

/** /client/projects/[id]: one project in full. */
export function PortalProjectView({ p, sprints, today, tz }: { p: PortalProject; sprints: ClientPortal['sprints']; today: string; tz: string }) {
  const work = projectWork(p.modules, p.targets);
  const hasAssignedTasks = p.modules.some((m) => m.owner && !isPhase(m.name));
  const earlier = p.delivered.slice(SHOWN);
  return (
    <>
      <WorkDataRefresh />
      <PageHead back={{ href: '/client', label: 'All projects' }} title={p.name}
        sub={p.leads.length ? `Led by ${names(p.leads)}` : 'Your team is being set up'} />
      <section className="card span-all portal-stages">
        <div className="card-head">
          <h2>Work progress</h2>
        </div>
        <div className="portal-progress">
          <span className="big-num">{hasAssignedTasks ? work.percent : 0}<span className="big-unit">%</span></span>
          <Progress value={hasAssignedTasks ? work.percent / 100 : 0} label={`${hasAssignedTasks ? work.percent : 0}% complete`} />
        </div>
      </section>
      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>Who’s on your project</h2><span className="muted">{p.team.length ? plural(p.team.length, 'person') : 'Being set up'}</span></div>
          {p.team.length ? <TeamList team={p.team.map((person) => ({ ...person, owns: [] }))} /> : <p className="empty sm">Your team is being set up. Everyone working on {p.name} shows up here with what they do.</p>}
        </section>
        <section className="card">
          <div className="card-head"><h2>Messages</h2><span className="muted">With the White Matrix team</span></div>
          <NotesThread notes={p.notes} tz={tz} empty="Ask a question or share feedback. The team replies here." />
          {!p.archived && <NoteForm projectId={p.id} placeholder="Write to the team" />}
        </section>
      </div>
      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>Delivered</h2><span className="muted">{p.delivered.length ? `${plural(p.delivered.length, 'item')}, newest first` : 'Nothing yet'}</span></div>
          {p.delivered.length ? (
            <>
              <ol className="proj-list deliveries">{p.delivered.slice(0, SHOWN).map((d) => <Delivery key={d.id} d={d} />)}</ol>
              {earlier.length > 0 && (
                <details className="more">
                  <summary>Show {earlier.length} earlier {earlier.length === 1 ? 'delivery' : 'deliveries'}</summary>
                  <ol className="proj-list deliveries">{earlier.map((d) => <Delivery key={d.id} d={d} />)}</ol>
                </details>
              )}
            </>
          ) : <p className="empty sm">Each delivery shows up here the day it’s done.</p>}
        </section>
        <section className="card">
          <div className="card-head"><h2>Planned</h2><span className="muted">This sprint and next</span></div>
          <Plan title="This sprint" start={sprints.now} items={p.planned.now} />
          <Plan title="Next sprint" start={sprints.next} items={p.planned.next} />
        </section>
      </div>
    </>
  );
}

const REQ_CHIP: Record<ProjectRequestStatus, [string, string]> = { waiting: ['chip live', 'Waiting'], accepted: ['chip accent', 'Accepted'], declined: ['chip', 'Declined'] };
const REQ_ICON: Record<ProjectRequestStatus, string> = { waiting: 'send', accepted: 'check', declined: 'x' };

function RequestItem({ r, follows, tz }: { r: ProjectRequest; follows: boolean; tz: string }) {
  const [chip, label] = REQ_CHIP[r.status];
  return (
    <li className={`client-req ${r.status}`}>
      <span className="circle xs dark"><Icon name={REQ_ICON[r.status]} size={14} /></span>
      <span className="req-main">
        <b>{r.name}</b>
        <span>Sent {fmtStamp(r.created_at, tz)}{r.wanted_by ? ` · wanted by ${fmtDateShort(r.wanted_by)}` : ''}</span>
        <span className="req-reason clamp">{r.details}</span>
        {r.decision_note && <span className="req-answer"><small>White Matrix</small>{r.decision_note}</span>}
      </span>
      <span className="req-side">
        <span className={chip}>{label}</span>
        {r.status === 'waiting' && <WithdrawRequest id={r.id} />}
        {r.status === 'accepted' && r.project_id && follows && (
          <Link className="btn ghost sm" href={`/client/projects/${r.project_id}`}>Follow<Icon name="arrow" size={14} /></Link>
        )}
      </span>
    </li>
  );
}

/** /client/requests: ask for a new project, and see every request with its answer. */
export function PortalRequests({ portal, today, tz }: { portal: ClientPortal; today: string; tz: string }) {
  const followed = new Set(portal.projects.map((p) => p.id));
  const waiting = portal.requests.filter((r) => r.status === 'waiting').length;
  return (
    <>
      <PageHead title="Requests" sub="Ask White Matrix for a new project. The answer shows up here" />
      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>New project</h2><Icon name="send" size={18} /></div>
          <RequestForm today={today} />
        </section>
        <section className="card">
          <div className="card-head"><h2>Your requests</h2><span className="muted">{waiting ? `${waiting} waiting` : 'Newest first'}</span></div>
          {portal.requests.length ? (
            <ul className="my-reqs">
              {portal.requests.map((r) => <RequestItem key={r.id} r={r} follows={!!r.project_id && followed.has(r.project_id)} tz={tz} />)}
            </ul>
          ) : <p className="empty sm">No requests yet. Send one and it waits here until White Matrix answers.</p>}
        </section>
      </div>
    </>
  );
}
