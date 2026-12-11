'use client';
// Incentive sprint editors. A lead: their projects, the sprint's targets, the claim's answers, submit and withdraw.
// The CEO and the super admin: the review panel and the company's project list.
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { addTarget, createProject, deleteTarget, pickProject, reviewSprint, saveSprint, submitSprint, updateProject, updateTarget, withdrawSprint } from '@/app/actions';
import { MILESTONES, PROJECT_KINDS, SPRINT_CAP, TRAINEE_KPIS, fmtDateShort, inr, kindLabel, milestoneLabel, traineeLabel } from '@/lib/format';
import type { ActionResult, Milestone, Project, ProjectKind, SprintStatus, SprintTarget, TraineeKpi } from '@/lib/types';
import { Spinner, toast } from './client';
import { DateField, Select } from './pickers';
import { AvatarStack, Icon, KindBadge } from './views';

export function useRun() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) toast(r.error, true); else if (r.message) toast(r.message);
        after?.(r);
      } catch {
        toast('Something went wrong. Check your connection and try again.', true);
      }
    });
  return [pending, run] as const;
}

/** Evidence is a link or a task reference. Only http(s) links become links. */
export function Evidence({ text }: { text: string }) {
  return /^https?:\/\/\S+$/i.test(text)
    ? <a className="tgt-link" href={text} target="_blank" rel="noopener noreferrer">{text.replace(/^https?:\/\//i, '')}</a>
    : <>{text}</>;
}

/* ---------------- projects ---------------- */
/** A lead's projects, the rest of the company's list to pick from, and a form for one that isn't listed yet. */
export function MyProjects({ projects, picked }: { projects: Project[]; picked: number[] }) {
  const [pending, run] = useRun();
  const [adding, setAdding] = useState(picked.length === 0);
  const mine = projects.filter((p) => picked.includes(p.id));
  const others = projects.filter((p) => !p.archived && !picked.includes(p.id));
  return (
    <>
      {mine.length ? (
        <ul className="proj-list">
          {mine.map((p) => (
            <li key={p.id} className={p.archived ? 'off' : undefined}>
              <Link className="proj-name proj-link" href={`/projects/${p.id}`} title="Modules, team and client messages"><b>{p.name}</b>{(p.client || p.archived) && <span>{p.archived ? 'Archived' : p.client}</span>}</Link>
              <KindBadge kind={p.kind} />
              <button type="button" className="icon-btn" disabled={pending} onClick={() => run(() => pickProject(p.id, false))} aria-label={`Remove ${p.name} from your projects`} title="Remove from my projects"><Icon name="x" size={15} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="empty sm">Pick the projects you are working on. Your sprint targets are set against them.</p>}
      {adding ? (
        <div className="proj-add">
          {others.length > 0 && (
            <>
              <p className="proj-sub">Company projects</p>
              <ul className="proj-list">
                {others.map((p) => (
                  <li key={p.id}>
                    <span className="proj-name"><b>{p.name}</b>{p.client && <span>{p.client}</span>}</span>
                    <KindBadge kind={p.kind} />
                    <button type="button" className="circle dark sm" disabled={pending} onClick={() => run(() => pickProject(p.id, true))} aria-label={`Add ${p.name} to your projects`} title="Add to my projects"><Icon name="plus" size={15} /></button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="proj-sub">{others.length ? 'Not listed? Add it' : 'Add a project'}</p>
          <NewProject />
          {mine.length > 0 && <button type="button" className="btn ghost sm" onClick={() => setAdding(false)}>Done</button>}
        </div>
      ) : <button type="button" className="btn ghost sm" onClick={() => setAdding(true)}><Icon name="plus" size={15} />Add a project</button>}
    </>
  );
}

const SHORT_KIND: Record<ProjectKind, string> = { client: 'Client', internal: 'Internal', tool: 'Tool' };

/** A new client project, internal project or internal tool. A lead who adds one is working on it. */
export function NewProject() {
  const [pending, run] = useRun();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ProjectKind>('client');
  const [client, setClient] = useState('');
  return (
    <form className="stack-form new-proj" onSubmit={(e) => {
      e.preventDefault();
      run(() => createProject({ name, kind, client }), (r) => { if (r.ok) { setName(''); setClient(''); } });
    }}>
      <div className="seg wide" role="radiogroup" aria-label="Project type">
        {PROJECT_KINDS.map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)} title={kindLabel(k)}>{SHORT_KIND[k]}</button>
        ))}
      </div>
      <label className="field"><span>{kindLabel(kind)} name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder={kind === 'client' ? 'e.g. EduPulse' : kind === 'internal' ? 'e.g. WMAIIC website' : 'e.g. Synq'} />
      </label>
      {kind === 'client' && (
        <label className="field"><span>Client <small className="muted">optional</small></span>
          <input value={client} onChange={(e) => setClient(e.target.value)} maxLength={80} placeholder="Who the project is for" />
        </label>
      )}
      <button className="btn dark sm" disabled={pending || !name.trim()}>{pending ? <><Spinner />Adding…</> : <><Icon name="plus" size={15} />Add project</>}</button>
    </form>
  );
}

type BoardProject = Project & { leads: { id: string; name: string }[] };

/** Every project by kind, with the leads on it. The CEO and the super admin rename, re-classify, archive or restore. */
export function ProjectsBoard({ projects }: { projects: BoardProject[] }) {
  const [showArchived, setShowArchived] = useState(false);
  const archived = projects.filter((p) => p.archived).length;
  const list = projects.filter((p) => showArchived || !p.archived);
  return (
    <div className="proj-board">
      {PROJECT_KINDS.map((k) => {
        const group = list.filter((p) => p.kind === k);
        return group.length > 0 && (
          <div key={k} className="proj-group">
            <p className="proj-sub"><KindBadge kind={k} /><span>{group.length}</span></p>
            <ul className="proj-list">{group.map((p) => <BoardRow key={p.id} p={p} />)}</ul>
          </div>
        );
      })}
      {!list.length && <p className="empty sm">No projects yet. Leads add them on their sprint page, or add one here.</p>}
      {archived > 0 && <button type="button" className="btn ghost sm" onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Hide archived' : `Show ${archived} archived`}</button>}
    </div>
  );
}

function BoardRow({ p }: { p: BoardProject }) {
  const [pending, run] = useRun();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(p.name);
  const [kind, setKind] = useState(p.kind);
  const [client, setClient] = useState(p.client ?? '');
  const cancel = () => { setEditing(false); setName(p.name); setKind(p.kind); setClient(p.client ?? ''); };
  if (editing) return (
    <li className="proj-editing">
      <form className="proj-edit" onSubmit={(e) => { e.preventDefault(); run(() => updateProject(p.id, { name, kind, client }), (r) => r.ok && setEditing(false)); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required aria-label="Project name" autoFocus />
        <Select label="Project type" value={kind} onChange={(v) => setKind(v as ProjectKind)} options={PROJECT_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))} />
        {kind === 'client' && <input value={client} onChange={(e) => setClient(e.target.value)} maxLength={80} placeholder="Client (optional)" aria-label="Client" />}
        <span className="row-gap">
          <button className="btn dark sm" disabled={pending}>{pending ? <Spinner /> : 'Save'}</button>
          <button type="button" className="btn ghost sm" onClick={cancel}>Cancel</button>
        </span>
      </form>
    </li>
  );
  return (
    <li className={`${p.archived ? 'off' : ''}${pending ? ' busy' : ''}`}>
      <Link className="proj-name proj-link" href={`/projects/${p.id}`} title="Modules, team and client messages"><b>{p.name}</b><span>{[p.client, p.archived ? 'Archived' : p.leads.length ? null : 'No lead yet'].filter(Boolean).join(' · ') || `${p.leads.length} ${p.leads.length === 1 ? 'lead' : 'leads'}`}</span></Link>
      {p.leads.length > 0 && <AvatarStack names={p.leads.map((l) => l.name)} size={26} max={3} />}
      <span className="task-actions">
        <button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={`Edit ${p.name}`} title="Edit"><Icon name="edit" size={16} /></button>
        <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => updateProject(p.id, { archived: !p.archived }))}>{p.archived ? 'Restore' : 'Archive'}</button>
      </span>
    </li>
  );
}

/* ---------------- targets ---------------- */
/** The sprint's targets. A lead ticks one off when it is done; its date and evidence go on the claim. */
export function Targets({ start, end, today, targets, projects, picked, editable }: {
  start: string; end: string; today: string; targets: SprintTarget[]; projects: Project[]; picked: number[]; editable: boolean;
}) {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const usable = projects.filter((p) => picked.includes(p.id) && !p.archived);
  const lastDay = end < today ? end : today; // done on a day inside the sprint, never in the future
  return (
    <>
      {targets.length ? (
        <ul className="tasks targets">
          {targets.map((t) => <TargetRow key={t.id} t={t} project={byId.get(t.project_id)} usable={usable} start={start} lastDay={lastDay} today={today} editable={editable} />)}
        </ul>
      ) : <p className="empty sm">{editable ? 'No targets yet. Add each milestone you plan to reach in this sprint.' : 'No targets for this sprint.'}</p>}
      {editable && (usable.length ? <AddTarget start={start} usable={usable} /> : <p className="all-clear"><Icon name="arrow" size={16} />Add the projects you work on, then set targets against them.</p>)}
    </>
  );
}

function TargetRow({ t, project, usable, start, lastDay, today, editable }: { t: SprintTarget; project?: Project; usable: Project[]; start: string; lastDay: string; today: string; editable: boolean }) {
  const [pending, run] = useRun();
  const [editing, setEditing] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const done = !!t.done_on;
  const started = lastDay >= start;
  return (
    <li className={`task target${done ? ' done' : ''}${pending ? ' busy' : ''}`}>
      <div className="task-inner">
        <div className="task-main">
          {editable ? (
            <button type="button" className="tgt-tick" role="checkbox" aria-checked={done} disabled={pending || (!done && !started)}
              onClick={() => run(() => updateTarget(t.id, { doneOn: done ? null : lastDay }))}
              aria-label={done ? `Mark “${t.title}” as not done` : `Mark “${t.title}” as done`} title={!started ? 'This sprint hasn’t started yet' : done ? 'Done. Click to undo' : 'Mark as done today'}>
              <Icon name="check" size={14} />
            </button>
          ) : <span className="tgt-tick" role="img" aria-label={done ? 'Done' : 'Not done'}><Icon name="check" size={14} /></span>}
          <span className="task-title">
            {t.title}
            <span className="tgt-meta">
              <span>{project?.name ?? 'Removed project'}</span>
              <span>{milestoneLabel(t.milestone)}</span>
              {t.done_on && <span className="tgt-date">Done {fmtDateShort(t.done_on)}</span>}
            </span>
          </span>
          {editable && (
            <span className="task-actions">
              <button type="button" className="icon-btn" onClick={() => setEditing(!editing)} aria-label={`Edit “${t.title}”`} aria-expanded={editing} title="Edit, date and evidence"><Icon name="edit" size={16} /></button>
              {confirmDel
                ? <button type="button" className="btn dark sm pop" disabled={pending} onClick={() => run(() => deleteTarget(t.id))} onBlur={() => setConfirmDel(false)} autoFocus>Delete?</button>
                : <button type="button" className="icon-btn" onClick={() => setConfirmDel(true)} aria-label={`Delete “${t.title}”`} title="Delete"><Icon name="trash" size={16} /></button>}
            </span>
          )}
        </div>
        {editing ? <TargetEditor t={t} project={project} usable={usable} start={start} lastDay={lastDay} today={today} onDone={() => setEditing(false)} />
          : t.evidence && <p className="task-note"><Icon name="note" size={13} /> <Evidence text={t.evidence} /></p>}
      </div>
    </li>
  );
}

function TargetEditor({ t, project, usable, start, lastDay, today, onDone }: { t: SprintTarget; project?: Project; usable: Project[]; start: string; lastDay: string; today: string; onDone: () => void }) {
  const [pending, run] = useRun();
  const [title, setTitle] = useState(t.title);
  const [projectId, setProjectId] = useState(t.project_id);
  const [milestone, setMilestone] = useState<Milestone>(t.milestone);
  const [doneOn, setDoneOn] = useState(t.done_on ?? '');
  const [evidence, setEvidence] = useState(t.evidence ?? '');
  // the target keeps its own project in the list even if that was archived or unpicked since
  const options = project && !usable.some((p) => p.id === project.id) ? [project, ...usable] : usable;
  return (
    <form className="tgt-edit" onSubmit={(e) => {
      e.preventDefault();
      run(() => updateTarget(t.id, { title, projectId, milestone, doneOn: doneOn || null, evidence }), (r) => r.ok && onDone());
    }}>
      <label className="field wide"><span>Target</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} required /></label>
      <label className="field"><span>Project</span>
        <Select label="Project" value={String(projectId)} onChange={(v) => setProjectId(Number(v))} options={options.map((p) => ({ value: String(p.id), label: p.name }))} />
      </label>
      <label className="field"><span>Milestone</span>
        <Select label="Milestone" value={milestone} onChange={(v) => setMilestone(v as Milestone)} options={MILESTONES.map((m) => ({ value: m, label: milestoneLabel(m) }))} />
      </label>
      <label className="field"><span>Completed on <small className="muted">empty = not done</small></span>
        <DateField label="Completed on" today={today} value={doneOn} min={start} max={lastDay} disabled={lastDay < start} clearable placeholder="Not done yet" onChange={setDoneOn} />
      </label>
      <label className="field"><span>Evidence link or task reference</span>
        <input value={evidence} onChange={(e) => setEvidence(e.target.value)} maxLength={500} placeholder="https://… or a task ID" />
      </label>
      <span className="row-gap wide">
        <button className="btn dark sm" disabled={pending}>{pending ? <><Spinner />Saving…</> : 'Save target'}</button>
        <button type="button" className="btn ghost sm" onClick={onDone}>Cancel</button>
      </span>
    </form>
  );
}

function AddTarget({ start, usable }: { start: string; usable: Project[] }) {
  const [pending, run] = useRun();
  const [projectId, setProjectId] = useState(usable[0].id);
  const [milestone, setMilestone] = useState<Milestone>(MILESTONES[0]);
  const [title, setTitle] = useState('');
  const pid = usable.some((p) => p.id === projectId) ? projectId : usable[0].id; // the chosen project may have been removed
  return (
    <form className="tgt-add" onSubmit={(e) => {
      e.preventDefault();
      const text = title.trim();
      if (text) run(() => addTarget(start, { projectId: pid, milestone, title: text }), (r) => r.ok && setTitle(''));
    }}>
      <span className="tgt-selects">
        <Select label="Project" value={String(pid)} onChange={(v) => setProjectId(Number(v))} options={usable.map((p) => ({ value: String(p.id), label: p.name }))} />
        <Select label="Milestone" value={milestone} onChange={(v) => setMilestone(v as Milestone)} options={MILESTONES.map((m) => ({ value: m, label: milestoneLabel(m) }))} />
      </span>
      <span className="task-add">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder="New target, e.g. Parent app live on UAT" aria-label="New target" />
        <button className="circle dark sm" aria-label="Add target" disabled={pending || !title.trim()}>{pending ? <Spinner /> : <Icon name="plus" size={16} />}</button>
      </span>
    </form>
  );
}

/* ---------------- the claim ---------------- */
/** The claim's own answers: the trainee KPI, additional achievements, and blockers or approved exceptions. */
export function SprintAnswers({ start, trainee, extras, notes }: { start: string; trainee: TraineeKpi | null; extras: string | null; notes: string | null }) {
  const [pending, run] = useRun();
  const [t, setT] = useState(trainee);
  const [x, setX] = useState(extras ?? '');
  const [n, setN] = useState(notes ?? '');
  const dirty = t !== trainee || x.trim() !== (extras ?? '') || n.trim() !== (notes ?? '');
  return (
    <form className="stack-form" onSubmit={(e) => { e.preventDefault(); run(() => saveSprint(start, { trainee: t, extras: x, notes: n })); }}>
      <fieldset className="choices">
        <legend>Trainee onboarding this month <small className="muted">At least one HR-selected trainee each calendar month</small></legend>
        {TRAINEE_KPIS.map((k) => (
          <label key={k} className={`choice${t === k ? ' on' : ''}`}>
            <input type="radio" name={`trainee-${start}`} checked={t === k} onChange={() => setT(k)} />
            <span>{traineeLabel(k)}</span>
          </label>
        ))}
      </fieldset>
      <label className="field"><span>Additional team achievements</span>
        <textarea value={x} onChange={(e) => setX(e.target.value)} maxLength={2000} rows={3} placeholder="Pre-sales support, coordination, quality, testing, documentation or handover, with links" />
      </label>
      <label className="field"><span>Dependencies, blockers or approved exceptions</span>
        <textarea value={n} onChange={(e) => setN(e.target.value)} maxLength={2000} rows={3} placeholder="Anything that held a milestone back, with evidence" />
      </label>
      <button className="btn dark sm" disabled={pending || !dirty}>{pending ? <><Spinner />Saving…</> : dirty ? 'Save answers' : 'Saved'}</button>
    </form>
  );
}

/** Submit from the sprint's last day, after the claim form's declaration; or take a submitted claim back. */
export function ClaimActions({ start, status, blocker }: { start: string; status: SprintStatus | null; blocker: string | null }) {
  const [pending, run] = useRun();
  const [confirming, setConfirming] = useState(false);
  if (status === 'approved') return null;
  if (status === 'submitted') return (
    <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => withdrawSprint(start))}>{pending ? <><Spinner />Withdrawing…</> : 'Withdraw to edit'}</button>
  );
  if (blocker) return <p className="claim-hint"><Icon name="clock" size={15} />{blocker}</p>;
  if (!confirming) return (
    <button type="button" className="btn dark" onClick={() => setConfirming(true)}><Icon name="send" size={16} />{status === 'returned' ? 'Resubmit claim' : 'Submit claim'}</button>
  );
  return (
    <div className="declare">
      <p>I confirm that the information above is accurate, that the milestones are distinct and supported by the evidence provided, and that this claim is submitted for HR / management verification.</p>
      <span className="row-gap">
        <button type="button" className="btn dark sm" disabled={pending} onClick={() => run(() => submitSprint(start), (r) => r.ok && setConfirming(false))}>
          {pending ? <><Spinner />Submitting…</> : <><Icon name="check" size={15} />Confirm and submit</>}
        </button>
        <button type="button" className="btn ghost sm" onClick={() => setConfirming(false)}>Cancel</button>
      </span>
    </div>
  );
}

/** The CEO's decision: an amount up to the ₹5,000 cap, or back to the lead with a note. */
export function ReviewPanel({ sprintId, status, amount, note, name }: { sprintId: number; status: SprintStatus; amount: number | null; note: string | null; name: string }) {
  const [pending, run] = useRun();
  const [value, setValue] = useState(amount != null ? String(amount) : '');
  const [text, setText] = useState(status === 'approved' ? note ?? '' : '');
  const first = name.split(' ')[0];
  const n = Number(value);
  const valid = value !== '' && Number.isInteger(n) && n >= 0 && n <= SPRINT_CAP;
  return (
    <form className="stack-form review" onSubmit={(e) => { e.preventDefault(); if (valid) run(() => reviewSprint(sprintId, 'approve', n, text)); }}>
      <label className="field"><span>Approved incentive <small className="muted">₹0 to {inr(SPRINT_CAP)}</small></span>
        <span className="amount-in">
          <b aria-hidden="true">₹</b>
          <input inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 5))} placeholder={String(SPRINT_CAP)} aria-label="Amount in rupees" />
          <button type="button" className="chip" onClick={() => setValue(String(SPRINT_CAP))}>Full {inr(SPRINT_CAP)}</button>
        </span>
      </label>
      {value !== '' && !valid && <p className="claim-hint">The cap is {inr(SPRINT_CAP)} a sprint.</p>}
      <label className="field"><span>Note to {first} <small className="muted">needed to return the claim</small></span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={3} placeholder="What you verified, KPI notes, or what to change" />
      </label>
      <span className="row-gap wrap">
        <button className="btn dark" disabled={pending || !valid}>{pending ? <Spinner /> : <Icon name="check" size={16} />}{status === 'approved' ? 'Update approval' : valid ? `Approve ${inr(n)}` : 'Approve'}</button>
        <button type="button" className="btn ghost" disabled={pending || !text.trim()} onClick={() => run(() => reviewSprint(sprintId, 'return', null, text))}>
          <Icon name="left" size={16} />Return to {first}
        </button>
      </span>
    </form>
  );
}
