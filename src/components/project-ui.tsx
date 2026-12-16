'use client';
// Staff editors for a project's modules and team, and the message box both staff and clients use.
import { useState } from 'react';
import Link from 'next/link';
import { isPhase } from '@/lib/project-assignment';
import { addModule, approveModule, assignProjectLead, deleteModule, postProjectNote, setProjectMember, updateModule } from '@/app/actions';
import type { ModuleView, MyModule, TeamMember } from '@/lib/data';
import { MODULE_STATUSES, moduleLabel } from '@/lib/format';
import type { ActionResult, ModuleStatus } from '@/lib/types';
import { Spinner } from './client';
import { DateField, Select, type Choice } from './pickers';
import { ModuleInfo, TeamList } from './project';
import { useRun } from './sprint-ui';
import { Icon } from './views';

const STATUS_CHOICES: Choice[] = MODULE_STATUSES.map((s) => ({ value: s, label: moduleLabel(s) }));
const NOBODY: Choice = { value: '', label: 'Nobody yet', icon: 'user' };

export function ProjectLeadEditor({ projectId, leads, people, disabled }: { projectId: number; leads: { id: string; name: string }[]; people: Choice[]; disabled: boolean }) {
  const [pending, run] = useRun();
  return (
    <div className="stack-form">
      {leads.length ? <ul className="proj-list">{leads.map((lead) => <li key={lead.id}>
        <span className="proj-name"><b>{lead.name}</b><span>Team lead</span></span>
        <button type="button" className="btn ghost sm" disabled={disabled || pending} onClick={() => run(() => assignProjectLead(projectId, lead.id, false))}>Remove</button>
      </li>)}</ul> : <p className="empty sm">No team lead assigned. Assign a lead to plan the work and update progress for the client.</p>}
      <Select label="Assign team lead" value="" placeholder="Assign a team lead…" disabled={disabled || pending} minWidth={220}
        options={people.filter((p) => !leads.some((l) => l.id === p.value))}
        onChange={(id) => run(() => assignProjectLead(projectId, id, true))} />
    </div>
  );
}

/** Write to the project's conversation: staff to the client, or a client to the team. */
export function NoteForm({ projectId, placeholder }: { projectId: number; placeholder: string }) {
  const [pending, run] = useRun();
  const [body, setBody] = useState('');
  return (
    <form className="note-form" onSubmit={(e) => { e.preventDefault(); run(() => postProjectNote(projectId, body), (r) => r.ok && setBody('')); }}>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={2000} required placeholder={placeholder} aria-label={placeholder} />
      <button className="btn dark sm" disabled={pending || !body.trim()}>{pending ? <Spinner /> : <Icon name="send" size={15} />}Send</button>
    </form>
  );
}

type ModuleFields = { name: string; details: string; phase: string; ownerId: string; dueOn: string; status: ModuleStatus; progress: number };

/** A module's fields. Adding asks for the name, details, who is in charge and the due date; editing adds status and progress. */
function ModuleForm({ initial, people, phases, today, editing, submit, onCancel }: {
  initial: ModuleFields; people: Choice[]; phases: Choice[]; today: string; editing: boolean; submit: (v: ModuleFields) => Promise<ActionResult>; onCancel?: () => void;
}) {
  const [pending, run] = useRun();
  const [v, setV] = useState(initial);
  const set = <K extends keyof ModuleFields>(k: K, value: ModuleFields[K]) => setV((o) => ({ ...o, [k]: value }));
  return (
    <form className="stack-form mod-form" onSubmit={(e) => { e.preventDefault(); run(() => submit(v), (r) => { if (r.ok && !editing) setV(initial); }); }}>
      <div className="mod-form-row">
        <label className="field"><span>Task</span>
          <input value={v.name} onChange={(e) => set('name', e.target.value)} maxLength={80} required placeholder="e.g. Payments" autoFocus={editing} />
        </label>
        <label className="field"><span>Assign to</span>
          <Select label="Assign task to" value={v.ownerId} onChange={(x) => set('ownerId', x)} options={[NOBODY, ...people]} minWidth={180} />
        </label>
        <label className="field"><span>Due <small className="muted">optional</small></span>
          <DateField label="Due" today={today} value={v.dueOn} clearable placeholder="No date" onChange={(x) => set('dueOn', x)} />
        </label>
      </div>
      {phases.length > 0 && !isPhase(v.name) && <label className="field"><span>Phase</span>
        <Select label="Task phase" value={v.phase} placeholder="Choose a phase" options={phases} onChange={(phase) => set('phase', phase)} />
      </label>}
      {editing && (
        <div className="mod-form-row">
          <label className="field"><span>Status</span>
            <Select label="Status" value={v.status} minWidth={160} options={STATUS_CHOICES}
              onChange={(x) => setV((o) => ({ ...o, status: x as ModuleStatus, progress: x === 'done' ? 100 : o.progress }))} />
          </label>
          <label className="field mod-range"><span>Progress <b>{v.progress}%</b></span>
            <input type="range" min={0} max={100} step={5} value={v.progress} aria-label="Progress"
              onChange={(e) => { const n = Number(e.target.value); setV((o) => ({ ...o, progress: n, status: o.status === 'done' && n < 100 ? 'testing' : o.status })); }} />
          </label>
        </div>
      )}
      <label className="field"><span>Details <small className="muted">optional, the client sees this</small></span>
        <input value={v.details} onChange={(e) => set('details', e.target.value)} maxLength={v.phase ? 492 - v.phase.length : 500} placeholder="What it covers" />
      </label>
      <span className="row-gap">
        <button className="btn dark sm" disabled={pending || !v.name.trim() || (phases.length > 0 && !isPhase(v.name) && !v.phase)}>{pending ? <Spinner /> : editing ? 'Save' : <><Icon name="plus" size={15} />Add task</>}</button>
        {onCancel && <button type="button" className="btn ghost sm" onClick={onCancel}>{editing ? 'Cancel' : 'Done'}</button>}
      </span>
    </form>
  );
}

const fields = (m?: ModuleView): ModuleFields =>
  ({ name: m?.name ?? '', details: (m?.details ?? '').replace(/^Phase\s+\d+[.:]\s*/i, ''), phase: m?.details?.match(/^Phase\s+(\d+)[.:]\s*/i)?.[1] ?? '', ownerId: m?.owner?.id ?? '', dueOn: m?.due_on ?? '', status: m?.status ?? 'planned', progress: m?.progress ?? 0 });
const payload = (v: ModuleFields) => ({ name: v.name, details: v.phase && !isPhase(v.name) ? `Phase ${v.phase}: ${v.details}` : v.details, ownerId: v.ownerId || null, dueOn: v.dueOn || null });

function EditableModule({ m, people, phases, today, disabled }: { m: ModuleView; people: Choice[]; phases: Choice[]; today: string; disabled: boolean }) {
  const [pending, run] = useRun();
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  if (editing) return (
    <li className="mod-row editing">
      <ModuleForm initial={fields(m)} people={people} phases={phases} today={today} editing onCancel={() => setEditing(false)}
        submit={async (v) => { const r = await updateModule(m.id, { ...payload(v), status: v.status, progress: v.progress }); if (r.ok) setEditing(false); return r; }} />
    </li>
  );
  return (
    <ModuleInfo m={m} today={today} actions={!disabled && (
      <span className={`mod-actions${pending ? ' busy' : ''}`}>
        {!isPhase(m.name) && <Select label={`Assign ${m.name} to`} value={m.owner?.id ?? ''} options={[NOBODY, ...people]} disabled={pending} minWidth={170}
          onChange={(ownerId) => run(() => updateModule(m.id, { ownerId: ownerId || null }))} />}
        <Select label={`Status of ${m.name}`} value={m.status} minWidth={150} options={STATUS_CHOICES} disabled={pending}
          onChange={(x) => x !== m.status && run(() => updateModule(m.id, { status: x }))} />
        <button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={`Edit ${m.name}`} title="Edit"><Icon name="edit" size={16} /></button>
        {sure ? (
          <button type="button" className="btn dark sm" autoFocus disabled={pending} onBlur={() => !pending && setSure(false)} onClick={() => run(() => deleteModule(m.id))}>
            {pending ? <Spinner /> : <Icon name="trash" size={14} />}Remove?
          </button>
        ) : <button type="button" className="icon-btn" onClick={() => setSure(true)} aria-label={`Remove ${m.name}`} title="Remove"><Icon name="trash" size={16} /></button>}
      </span>
    )} />
  );
}

/** The project's modules with quick status changes, edit and remove, and a form to add more. */
export function ModulesEditor({ projectId, modules, people, today, disabled }: { projectId: number; modules: ModuleView[]; people: Choice[]; today: string; disabled: boolean }) {
  const [adding, setAdding] = useState(modules.length === 0);
  const phases = modules.filter((m) => isPhase(m.name)).map((m) => ({ value: m.name.match(/\d+/)![0], label: m.name }));
  return (
    <>
      {modules.length ? <ol className="mod-list">{modules.map((m) => <EditableModule key={m.id} m={m} people={people} phases={phases} today={today} disabled={disabled} />)}</ol>
        : <p className="empty sm">No modules yet. Add the parts of the project (login, payments, admin panel…) and who is in charge of each. The client sees them on their portal.</p>}
      {!disabled && (adding
        ? <ModuleForm initial={fields()} people={people} phases={phases} today={today} editing={false} submit={(v) => addModule(projectId, payload(v))} onCancel={modules.length ? () => setAdding(false) : undefined} />
        : <button type="button" className="btn ghost sm" onClick={() => setAdding(true)}><Icon name="plus" size={15} />Add a task</button>)}
    </>
  );
}

/** The team: leads come from the sprint pages; anyone else is added here with their role, or taken off. */
export function TeamEditor({ projectId, team, members, people, disabled }: {
  projectId: number; team: TeamMember[]; members: { id: string; role: string }[]; people: Choice[]; disabled: boolean;
}) {
  const [pending, run] = useRun();
  const [who, setWho] = useState('');
  const [role, setRole] = useState('');
  const onTeam = new Set(members.map((m) => m.id));
  return (
    <>
      {team.length ? (
        <TeamList team={team} actions={(t) => !disabled && onTeam.has(t.id) && (
          <button type="button" className="icon-btn" disabled={pending} onClick={() => run(() => setProjectMember(projectId, t.id, null))} aria-label={`Take ${t.name} off the team`} title="Take off the team"><Icon name="x" size={15} /></button>
        )} />
      ) : <p className="empty sm">Add who works on this project and what they do. Leads join from their sprint page.</p>}
      {!disabled && (
        <form className="team-add" onSubmit={(e) => { e.preventDefault(); run(() => setProjectMember(projectId, who, role), (r) => { if (r.ok) { setWho(''); setRole(''); } }); }}>
          <Select label="Person" value={who} onChange={(x) => { setWho(x); const m = members.find((p) => p.id === x); if (m) setRole(m.role); }} placeholder="Add a person"
            options={people.map((p) => ({ ...p, hint: onTeam.has(p.value) ? 'on the team' : undefined }))} minWidth={170} />
          <input value={role} onChange={(e) => setRole(e.target.value)} maxLength={60} placeholder="Role, e.g. Frontend" aria-label="Role" />
          <button className="btn dark sm" disabled={pending || !who || !role.trim()}>{pending ? <Spinner /> : onTeam.has(who) ? 'Save' : 'Add'}</button>
        </form>
      )}
    </>
  );
}

const PROGRESS_CHOICES: Choice[] = Array.from({ length: 11 }, (_, i) => ({ value: String(i * 10), label: `${i * 10}%` }));

/** One module the viewer is in charge of: move its status and progress; the client sees it on their portal. */
function MyModuleRow({ m, today }: { m: MyModule; today: string }) {
  const [pending, run] = useRun();
  return (
    <ModuleInfo m={m} today={today} hideOwner actions={
      <span className={`mod-actions${pending ? ' busy' : ''}`}>
        <Select label={`Status of ${m.name}`} value={m.status} minWidth={140} options={STATUS_CHOICES} disabled={pending}
          onChange={(x) => x !== m.status && run(() => updateModule(m.id, { status: x }))} />
        <Select label={`Progress of ${m.name}`} value={String(m.progress)} minWidth={96} options={m.progress % 10 ? [...PROGRESS_CHOICES, { value: String(m.progress), label: `${m.progress}%` }].sort((a, b) => Number(a.value) - Number(b.value)) : PROGRESS_CHOICES} disabled={pending}
          onChange={(x) => run(() => updateModule(m.id, { progress: Number(x) }))} />
      </span>
    } />
  );
}

/** The modules someone is in charge of, across projects, with each project named above its modules. */
export function MyModules({ modules, today }: { modules: MyModule[]; today: string }) {
  const projects = [...new Map(modules.map((m) => [m.project.id, m.project])).values()];
  return (
    <section className="card span-all">
      <div className="card-head"><h2>My modules</h2><span className="muted">{modules.length ? `${modules.length} in your charge · clients see every update` : 'Nothing in your charge'}</span></div>
      {modules.length ? projects.map((p) => (
        <div key={p.id} className="plan-group">
          <span className="team-label">{p.name.toUpperCase()}</span>
          <Link className="btn ghost sm" href={`/projects/${p.id}`}>Open project / record work</Link>
          <ol className="mod-list">{modules.filter((m) => m.project.id === p.id).map((m) => <MyModuleRow key={m.id} m={m} today={today} />)}</ol>
        </div>
      )) : <p className="empty sm">When a lead puts you in charge of a module, it shows up here to update.</p>}
    </section>
  );
}

/** A client signs off a module that is in testing. */
export function ApproveModule({ id, name }: { id: number; name: string }) {
  const [pending, run] = useRun();
  const [sure, setSure] = useState(false);
  return (
    <span className="mod-actions">
      {sure ? (
        <button type="button" className="btn dark sm" autoFocus disabled={pending} onBlur={() => !pending && setSure(false)} onClick={() => run(() => approveModule(id))}>
          {pending ? <Spinner /> : <Icon name="check" size={14} />}Confirm sign-off
        </button>
      ) : <button type="button" className="btn ghost sm" onClick={() => setSure(true)} aria-label={`Approve ${name}`}><Icon name="check" size={14} />Approve</button>}
    </span>
  );
}
