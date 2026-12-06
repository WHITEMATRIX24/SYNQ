// Incentive sprint views: a lead's own sprint (/sprint), the same view with the review panel for the CEO and the super admin
// (/sprints/[id]), the CEO's board (/sprints), and the summary cards on the team page and the dashboards.
import Link from 'next/link';
import type { LeadSprint, SprintBoard, SprintKpis } from '@/lib/data';
import { MONTH_CAP, claimState, divisionShort, fmtDateShort, fmtStamp, inr, monthYear, plural, sprintAfter, sprintBefore, sprintName, sprintOf, sprintRange, traineeLabel } from '@/lib/format';
import type { Profile, Sprint, SprintStatus, TraineeKpi } from '@/lib/types';
import { NavLink } from './nav-link';
import { ClaimActions, MyProjects, NewProject, ProjectsBoard, ReviewPanel, SprintAnswers, Targets } from './sprint-ui';
import { Avatar, Icon, KindBadge, PageHead, Progress, RoleChip, withQuery } from './views';

/** A sprint's page link; the current sprint needs no ?s=. */
const sprintHref = (path: string, start: string, today: string) => withQuery(path, { s: start === sprintOf(today).start ? null : start });
/** Days left in a sprint, today included: all of it before it starts, 0 once it has ended. */
const daysLeftIn = (start: string, today: string) =>
  Math.max(0, Math.round((Date.parse(sprintOf(start).end) - Date.parse(today < start ? start : today)) / 864e5) + 1);
const daysLeft = (n: number) => (n === 1 ? 'day left' : 'days left');
const when = (start: string, today: string) => {
  const s = sprintOf(start);
  if (today < start) return `Starts ${fmtDateShort(start)}`;
  if (today <= s.end) return today === s.end ? 'Last day' : `${daysLeftIn(start, today)} days left`;
  return today === s.due ? 'Claim due today' : `Ended ${fmtDateShort(s.end)}`;
};

export function ClaimChip({ status, start, today }: { status: SprintStatus | null | undefined; start: string; today: string }) {
  const c = claimState(status, start, today);
  return <span className={`chip${c.tone === 'plain' ? '' : ` ${c.tone}`}`}>{c.label}</span>;
}

/** Previous and next sprint, and back to the current one. Planning reaches one sprint ahead. */
function SprintNav({ start, today, path }: { start: string; today: string; path: string }) {
  const current = sprintOf(today).start, next = sprintAfter(start);
  return (
    <nav className="sprint-nav" aria-label="Choose sprint">
      <NavLink className="circle sm" href={sprintHref(path, sprintBefore(start), today)} aria-label="Previous sprint" scroll={false}><Icon name="left" size={16} /></NavLink>
      {next <= sprintAfter(current)
        ? <NavLink className="circle sm" href={sprintHref(path, next, today)} aria-label="Next sprint" scroll={false}><Icon name="right" size={16} /></NavLink>
        : <span className="circle sm off" aria-hidden="true"><Icon name="right" size={16} /></span>}
      {start !== current && <NavLink className="chip" href={sprintHref(path, current, today)} scroll={false}>This sprint</NavLink>}
    </nav>
  );
}

/* ---------------- KPIs ---------------- */
type KpiState = 'yes' | 'part' | 'no' | 'open';
const KPI_ICON: Record<KpiState, string> = { yes: 'check', part: 'check', no: 'x', open: 'clock' };
/** The claim form's four mandatory KPIs. While the sprint runs, a KPI not met yet is "open", not failed. */
function KpiList({ kpis, trainee, live }: { kpis: SprintKpis; trainee: TraineeKpi | null; live: boolean }) {
  const miss: KpiState = live ? 'open' : 'no';
  const items: { state: KpiState; label: string; sub: string }[] = [
    { state: kpis.client ? 'yes' : miss, label: 'Client project milestone', sub: kpis.client ? 'Done this sprint' : live ? 'None done yet this sprint' : 'None done this sprint' },
    { state: trainee === 'yes' ? 'yes' : trainee === 'exception' ? 'part' : trainee === 'no' ? 'no' : 'open', label: 'Trainee onboarding this month', sub: trainee ? traineeLabel(trainee) : 'Not answered yet' },
    { state: kpis.internal ? 'yes' : miss, label: 'WhiteMatrix internal project progress', sub: kpis.internal ? 'Progress this sprint' : live ? 'None yet this sprint' : 'None this sprint' },
    { state: kpis.internal5 ? 'yes' : miss, label: 'Internal progress in the last five sprints', sub: kpis.internal5 ? 'Met' : 'Needed at least once every five sprints' },
  ];
  return (
    <ul className="pill-list kpis">
      {items.map((k) => (
        <li key={k.label} className={`kpi ${k.state}`}>
          <span className="circle xs"><Icon name={KPI_ICON[k.state]} size={15} /></span>
          <span><b>{k.label}</b><span>{k.sub}</span></span>
        </li>
      ))}
    </ul>
  );
}

function Met({ ok, part = false }: { ok: boolean; part?: boolean }) {
  const label = ok ? (part ? 'Exception requested' : 'Met') : 'Not met';
  return <span className={`met ${ok ? (part ? 'part' : 'yes') : 'no'}`} title={label} role="img" aria-label={label}><Icon name={ok ? 'check' : 'x'} size={13} /></span>;
}

/* ---------------- a lead's sprint ---------------- */
type Lead = Pick<Profile, 'id' | 'name' | 'role' | 'division'>;

/** A lead's sprint. 'lead' = their own page, editable until submitted; 'review' = the CEO's read-only view with the review panel. */
export function SprintView({ data, lead, start, today, tz, mode, path, back }: {
  data: LeadSprint; lead: Lead; start: string; today: string; tz: string; mode: 'lead' | 'review'; path: string; back?: { href: string; label: string };
}) {
  const s = sprintOf(start);
  const { sprint, targets } = data;
  const status = sprint?.status ?? null;
  const editable = mode === 'lead' && status !== 'submitted' && status !== 'approved';
  const done = targets.filter((t) => t.done_on).length;
  const first = lead.name.split(' ')[0];
  const mine = data.projects.filter((p) => data.picked.includes(p.id));
  // the same rules submitSprint() checks, said up front
  const blocker = today < s.end ? `You can submit from ${fmtDateShort(s.end)}, the sprint’s last day.`
    : !sprint ? 'Add the targets you reached in this sprint first.'
    : !sprint.trainee_kpi ? 'Answer the trainee question and save to submit.'
    : !done && !sprint.extras ? 'Tick off a target, or describe your team’s achievements, to submit.' : null;
  return (
    <>
      <PageHead title={mode === 'lead' ? 'Incentive sprint' : lead.name} back={back} sub={`${sprintName(start)} · ${sprintRange(start)}`}
        right={<span className="head-chips">
          {mode === 'review' && <RoleChip role={lead.role} division={lead.division} />}
          <ClaimChip status={status} start={start} today={today} />
          <span className="chip">Claim due {fmtDateShort(s.due)}</span>
          <SprintNav start={start} today={today} path={path} />
        </span>} />
      {status === 'returned' && sprint?.review_note && (
        <p className="banner note"><Icon name="note" size={16} />Returned{sprint.reviewer_name ? ` by ${sprint.reviewer_name}` : ''}: {sprint.review_note}</p>
      )}

      <div className="grid-sprint">
        <section className="card ink sprint-hero">
          <div className="card-head"><h2>{sprintName(start)}</h2><span className="muted">{when(start, today)}</span></div>
          <div className="big-num">{done}<span className="big-unit">/ {targets.length} {targets.length === 1 ? 'target' : 'targets'} done</span></div>
          <Progress value={targets.length ? done / targets.length : 0} label="Targets done" />
          <div className="hero-foot">
            <span><b>{status === 'approved' ? inr(sprint!.amount ?? 0) : '–'}</b><span>approved this sprint</span></span>
            <span><b>{inr(data.monthTotal)}</b><span>of {inr(MONTH_CAP)} in {monthYear(start).split(' ')[0]}</span></span>
          </div>
        </section>
        <section className="card">
          <div className="card-head"><h2>Mandatory KPIs</h2><span className="muted">As on the claim form</span></div>
          <KpiList kpis={data.kpis} trainee={sprint?.trainee_kpi ?? null} live={today <= s.end} />
        </section>
      </div>

      <div className="grid-lead">
        <section className="card" id="targets">
          <div className="card-head"><h2>Targets</h2><span className="muted">{targets.length ? `${done} of ${targets.length} done` : 'Milestones for this sprint'}</span></div>
          <Targets start={start} end={s.end} today={today} targets={targets} projects={data.projects} picked={data.picked} editable={editable} />
        </section>
        <section className="card">
          <div className="card-head"><h2>{mode === 'lead' ? 'Your projects' : 'Projects'}</h2><span className="muted">{plural(mine.length, 'project')}</span></div>
          {mode === 'lead' ? <MyProjects projects={data.projects} picked={data.picked} />
            : mine.length ? (
              <ul className="proj-list">
                {mine.map((p) => (
                  <li key={p.id} className={p.archived ? 'off' : undefined}>
                    <span className="proj-name"><b>{p.name}</b>{p.client && <span>{p.client}</span>}</span><KindBadge kind={p.kind} />
                  </li>
                ))}
              </ul>
            ) : <p className="empty sm">{first} hasn’t picked any projects yet.</p>}
        </section>
      </div>

      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>Claim details</h2><span className="muted">{editable ? 'Part of the claim' : mode === 'lead' ? (status === 'approved' ? 'Approved' : 'Locked while submitted') : `From ${first}`}</span></div>
          {editable
            ? <SprintAnswers key={sprint?.id ?? start} start={start} trainee={sprint?.trainee_kpi ?? null} extras={sprint?.extras ?? null} notes={sprint?.notes ?? null} />
            : <Answers sprint={sprint} />}
        </section>
        <section className="card claim">
          <div className="card-head"><h2>{mode === 'lead' ? 'Your claim' : 'Review'}</h2><ClaimChip status={status} start={start} today={today} /></div>
          <ClaimFacts sprint={sprint} tz={tz} />
          {mode === 'lead' ? <ClaimActions start={start} status={status} blocker={blocker} />
            : sprint && (status === 'submitted' || status === 'approved')
              ? <ReviewPanel key={`${sprint.id}-${status}`} sprintId={sprint.id} status={status} amount={sprint.amount} note={sprint.review_note} name={lead.name} />
              : <p className="claim-hint"><Icon name="clock" size={15} />{status === 'returned' ? `Returned to ${first} for changes.` : `${first} hasn’t submitted this claim yet.`}</p>}
        </section>
      </div>

      <section className="card span-all">
        <div className="card-head"><h2>Recent claims</h2><span className="muted">{data.history.length ? `Last ${plural(data.history.length, 'sprint')}` : 'None yet'}</span></div>
        <History items={data.history} start={start} today={today} path={path} />
      </section>
    </>
  );
}

function Answers({ sprint }: { sprint: Sprint | null }) {
  if (!sprint) return <p className="empty sm">Nothing filled in yet.</p>;
  return (
    <dl className="answers">
      <dt>Trainee onboarding this month</dt><dd>{sprint.trainee_kpi ? traineeLabel(sprint.trainee_kpi) : 'Not answered'}</dd>
      <dt>Additional team achievements</dt><dd>{sprint.extras ?? '–'}</dd>
      <dt>Dependencies, blockers or approved exceptions</dt><dd>{sprint.notes ?? '–'}</dd>
    </dl>
  );
}

function ClaimFacts({ sprint, tz }: { sprint: Sprint | null; tz: string }) {
  if (!sprint || (!sprint.submitted_at && !sprint.reviewed_at)) return null;
  return (
    <dl className="answers facts">
      {sprint.submitted_at && <><dt>Submitted</dt><dd>{fmtStamp(sprint.submitted_at, tz)}</dd></>}
      {sprint.reviewed_at && <><dt>{sprint.status === 'returned' ? 'Returned' : 'Reviewed'}</dt><dd>{sprint.reviewer_name ?? 'Former reviewer'} · {fmtStamp(sprint.reviewed_at, tz)}</dd></>}
      {sprint.status === 'approved' && <><dt>Approved incentive</dt><dd className="amount">{inr(sprint.amount ?? 0)}</dd></>}
      {sprint.review_note && sprint.status === 'approved' && <><dt>Note</dt><dd>{sprint.review_note}</dd></>}
    </dl>
  );
}

function History({ items, start, today, path }: { items: Sprint[]; start: string; today: string; path: string }) {
  if (!items.length) return <p className="empty sm">Claims show up here once a sprint has targets.</p>;
  return (
    <ul className="pill-list claims">
      {items.map((x) => (
        <li key={x.id} className={x.starts_on === start ? 'on' : undefined}>
          <span className={`circle xs ${x.status === 'approved' ? 'accent' : 'dark'}`}><Icon name={x.status === 'approved' ? 'rupee' : 'target'} size={15} /></span>
          <span><b>{sprintName(x.starts_on)} · {sprintRange(x.starts_on)}</b><span>{claimState(x.status, x.starts_on, today).label}{x.status === 'approved' ? ` · ${inr(x.amount ?? 0)}` : ''}</span></span>
          {x.starts_on === start ? <span className="chip">Viewing</span>
            : <NavLink className="circle sm" href={sprintHref(path, x.starts_on, today)} scroll={false} aria-label={`Open ${sprintName(x.starts_on)}, ${sprintRange(x.starts_on)}`}><Icon name="arrow" size={15} /></NavLink>}
        </li>
      ))}
    </ul>
  );
}

/* ---------------- summary cards ---------------- */
/** On a lead's team page: this sprint at a glance, and a nudge while the last sprint's claim is unsent. */
export function SprintCard({ data, today }: { data: LeadSprint; today: string }) {
  const start = sprintOf(today).start, prev = sprintBefore(start);
  const done = data.targets.filter((t) => t.done_on).length;
  const met = [data.kpis.client, data.kpis.internal, data.kpis.internal5, data.sprint?.trainee_kpi === 'yes' || data.sprint?.trainee_kpi === 'exception'].filter(Boolean).length;
  const unsent = data.history.find((x) => x.starts_on === prev && (x.status === 'open' || x.status === 'returned'));
  return (
    <section className="card sprint-card span-all">
      <div className="card-head">
        <h2><Icon name="target" size={18} /> Incentive sprint</h2>
        <NavLink className="chip" href="/sprint">{sprintName(start)} · {when(start, today)}<Icon name="arrow" size={14} /></NavLink>
      </div>
      <div className="div-stats">
        <span><b>{done}<small>/{data.targets.length}</small></b><span className="muted">targets done</span></span>
        <span><b>{met}<small>/4</small></b><span className="muted">KPIs met</span></span>
        <span><b>{daysLeftIn(start, today)}</b><span className="muted">{daysLeft(daysLeftIn(start, today))}</span></span>
        <span><b>{inr(data.monthTotal)}</b><span className="muted">approved in {monthYear(start).split(' ')[0]}</span></span>
      </div>
      {unsent && (
        <NavLink className="claim-hint link" href={sprintHref('/sprint', prev, today)}>
          <Icon name="clock" size={15} />Your {sprintName(prev)} claim ({sprintRange(prev)}) {unsent.status === 'returned' ? 'was returned for changes' : today === sprintOf(prev).due ? 'is due today' : 'isn’t submitted yet'}.
        </NavLink>
      )}
    </section>
  );
}

/** On the CEO's and super admin's dashboards: claims waiting for review and how the leads' sprint is going. */
export function SprintPulse({ board, today }: { board: SprintBoard; today: string }) {
  const start = sprintOf(today).start;
  return (
    <section className="card sprint-card span-all">
      <div className="card-head">
        <h2><Icon name="target" size={18} /> Incentive sprints</h2>
        <NavLink className={`chip${board.queue.length ? ' solid' : ''}`} href="/sprints">{board.queue.length ? `${plural(board.queue.length, 'claim')} to review` : 'Open the board'}<Icon name="arrow" size={14} /></NavLink>
      </div>
      <div className="div-stats">
        <span><b>{board.queue.length}</b><span className="muted">waiting for review</span></span>
        <span><b>{board.rows.filter((r) => r.targets > 0).length}<small>/{board.rows.length}</small></b><span className="muted">leads with targets</span></span>
        <span><b>{board.rows.filter((r) => r.done > 0).length}</b><span className="muted">with a target done</span></span>
        <span><b>{daysLeftIn(start, today)}</b><span className="muted">{daysLeft(daysLeftIn(start, today))} in {sprintName(start)}</span></span>
      </div>
    </section>
  );
}

/* ---------------- the CEO's board ---------------- */
export function SprintBoardView({ board, start, today, tz, viewer }: { board: SprintBoard; start: string; today: string; tz: string; viewer: Pick<Profile, 'role' | 'division'> }) {
  const s = sprintOf(start);
  const done = board.rows.reduce((n, r) => n + r.done, 0), total = board.rows.reduce((n, r) => n + r.targets, 0);
  const approved = board.rows.reduce((n, r) => n + (r.sprint?.status === 'approved' ? r.sprint.amount ?? 0 : 0), 0);
  const leadHref = (id: string, st: string) => sprintHref(`/sprints/${id}`, st, today);
  return (
    <>
      <PageHead title="Incentive sprints" sub={`${sprintName(start)} · ${sprintRange(start)}`}
        right={<span className="head-chips">
          <RoleChip role={viewer.role} division={viewer.division} />
          {board.queue.length > 0 && <a className="chip solid" href="#review">{plural(board.queue.length, 'claim')} to review</a>}
          <span className="chip">Claims due {fmtDateShort(s.due)}</span>
          <SprintNav start={start} today={today} path="/sprints" />
        </span>} />

      <div className="grid-sprint">
        <section className="card ink sprint-hero">
          <div className="card-head"><h2>{sprintName(start)}</h2><span className="muted">{when(start, today)}</span></div>
          <div className="big-num">{done}<span className="big-unit">/ {total} targets done</span></div>
          <Progress value={total ? done / total : 0} label="Targets done across all leads" />
          <div className="hero-foot">
            <span><b>{board.rows.filter((r) => r.targets > 0).length}/{board.rows.length}</b><span>leads with targets</span></span>
            <span><b>{inr(approved)}</b><span>approved this sprint</span></span>
          </div>
        </section>
        <section className="card" id="review">
          <div className="card-head"><h2>Waiting for review</h2><span className="muted">{board.queue.length ? 'Oldest first' : 'All caught up'}</span></div>
          {board.queue.length ? (
            <ul className="pill-list queue">
              {board.queue.map(({ sprint: q, name, avatar }) => (
                <li key={q.id}>
                  <Avatar name={name} size={40} src={avatar} />
                  <span><b>{name}</b><span>{sprintName(q.starts_on)} · {sprintRange(q.starts_on)}{q.submitted_at ? ` · sent ${fmtStamp(q.submitted_at, tz)}` : ''}</span></span>
                  <NavLink className="btn dark sm" href={leadHref(q.lead_id, q.starts_on)}>Review</NavLink>
                </li>
              ))}
            </ul>
          ) : <p className="all-clear"><Icon name="check" size={16} />No claims waiting. Leads submit from each sprint’s last day.</p>}
        </section>
      </div>

      <section className="card span-all">
        <div className="card-head"><h2>Team leads</h2><span className="muted">KPIs come from each lead’s ticked-off targets</span></div>
        {board.rows.length ? (
          <div className="table-wrap">
            <table className="table sprint-table">
              <thead><tr><th>Lead</th><th>Targets</th><th>Client</th><th>Internal</th><th>5 sprints</th><th>Trainee</th><th>Claim</th><th className="num">Sprint</th><th className="num">Month</th></tr></thead>
              <tbody>
                {board.rows.map((r) => (
                  <tr key={r.lead.id}>
                    <td><Link className="person-cell" href={leadHref(r.lead.id, start)}><Avatar name={r.lead.name} size={32} src={r.lead.avatar_url} /><span><b>{r.lead.name}</b><span className="muted">{r.team ?? 'No team'}{r.lead.division ? ` · ${divisionShort(r.lead.division)}` : ''}</span></span></Link></td>
                    <td><span className="tgt-cell"><b>{r.done}/{r.targets}</b><Progress value={r.targets ? r.done / r.targets : 0} label={`${r.lead.name}: targets done`} /></span></td>
                    <td><Met ok={r.kpis.client} /></td>
                    <td><Met ok={r.kpis.internal} /></td>
                    <td><Met ok={r.kpis.internal5} /></td>
                    <td>{r.sprint?.trainee_kpi ? <Met ok={r.sprint.trainee_kpi !== 'no'} part={r.sprint.trainee_kpi === 'exception'} /> : <span className="muted">–</span>}</td>
                    <td>{r.sprint ? <ClaimChip status={r.sprint.status} start={start} today={today} /> : <span className="muted">No targets</span>}</td>
                    <td className="num">{r.sprint?.status === 'approved' ? inr(r.sprint.amount ?? 0) : '–'}</td>
                    <td className="num">{inr(r.monthTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="empty">No active team leads yet. The super admin adds them on the People page.</p>}
      </section>

      <div className="grid-msg">
        <section className="card">
          <div className="card-head"><h2>Projects</h2><span className="muted">{plural(board.projects.filter((p) => !p.archived).length, 'active project')}</span></div>
          <ProjectsBoard projects={board.projects} />
        </section>
        <section className="card">
          <div className="card-head"><h2>New project</h2><span className="muted">Leads can add projects too</span></div>
          <NewProject />
        </section>
      </div>
    </>
  );
}

/** Shown in place of the sprint pages until the sprint migration has been run. */
export function SprintSetup({ title, back }: { title: string; back?: { href: string; label: string } }) {
  return (
    <>
      <PageHead title={title} back={back} sub="Not set up yet" />
      <section className="card empty-card span-all">
        <h2>Incentive sprints are almost ready</h2>
        <p className="muted">The database needs one more step: run <code>supabase/migrations/20261208000000_sprints.sql</code> once in the Supabase SQL editor, then reload this page.</p>
      </section>
    </>
  );
}
