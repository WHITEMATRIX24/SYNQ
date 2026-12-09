'use client';
// The Clients tab (CEO and super admin): client sign-ins (the Client door on the sign-in page), the projects each client follows, and their requests.
import { useMemo, useState } from 'react';
import { createClientAccount, decideRequest, setClientProject, updateClientAccount } from '@/app/actions';
import type { ClientsDesk } from '@/lib/data';
import { firstName, fmtDateShort, fmtStamp, kindLabel, plural } from '@/lib/format';
import type { Project } from '@/lib/types';
import { PasswordField, randomPassword, toUsername } from './admin-ui';
import { Modal, Spinner, toast, useModalClose } from './client';
import { Select } from './pickers';
import { useRun } from './sprint-ui';
import { Avatar, Icon } from './views';

type Client = ClientsDesk['clients'][number];
type Ask = ClientsDesk['waiting'][number];

const projectOptions = (projects: Project[], picked: number[]) => projects
  .filter((p) => !p.archived || picked.includes(p.id))
  .map((p) => ({ value: String(p.id), label: p.name, hint: p.client ?? kindLabel(p.kind), on: picked.includes(p.id) }));

export function ClientsManager({ desk, tz }: { desk: ClientsDesk; tz: string }) {
  const [filter, setFilter] = useState('');
  const [show, setShow] = useState<'active' | 'off'>('active');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Client | null>(null);
  const off = desk.clients.filter((c) => !c.active).length;
  const shown = useMemo(() => desk.clients.filter((c) => (show === 'active' ? c.active : !c.active)
    && (!filter || `${c.name} ${c.company} ${c.username}`.toLowerCase().includes(filter.toLowerCase()))), [desk.clients, filter, show]);
  const byId = new Map(desk.projects.map((p) => [p.id, p]));

  return (
    <>
      {desk.waiting.length > 0 && (
        <section className="card span-all" id="requests">
          <div className="card-head"><h2>Requests waiting <sup>{desk.waiting.length}</sup></h2><span className="muted">Oldest first</span></div>
          <ul className="req-list">{desk.waiting.map((r) => <AskRow key={r.id} r={r} projects={desk.projects} tz={tz} />)}</ul>
        </section>
      )}

      <div className="toolbar">
        <label className="pill outline search inline"><Icon name="search" size={16} />
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search name, company or username" aria-label="Search clients" />
        </label>
        <nav className="seg" aria-label="Filter clients">
          <button type="button" className={show === 'active' ? 'on' : ''} aria-pressed={show === 'active'} onClick={() => setShow('active')}>Active {desk.clients.length - off}</button>
          <button type="button" className={show === 'off' ? 'on' : ''} aria-pressed={show === 'off'} onClick={() => setShow('off')}>Deactivated {off}</button>
        </nav>
        <button type="button" className="pill dark" onClick={() => setAdding(true)}><span className="circle xs light"><Icon name="plus" size={14} /></span>Add client</button>
      </div>

      <section className="card span-all">
        {shown.length ? (
          <div className="table-wrap">
            <table className="table clients-table">
              <thead><tr><th>Client</th><th>Company</th><th>Projects they follow</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>{shown.map((c) => <ClientRow key={c.id} c={c} projects={desk.projects} byId={byId} onEdit={() => setEditing(c)} />)}</tbody>
            </table>
          </div>
        ) : <p className="empty">{desk.clients.length ? (filter ? 'Nobody matches.' : show === 'off' ? 'No deactivated clients.' : 'No active clients.')
          : 'No clients yet. Add one, give them their projects, and share the sign-in: they tap Client on the sign-in page.'}</p>}
      </section>

      {desk.answered.length > 0 && (
        <section className="card span-all">
          <div className="card-head"><h2>Answered requests</h2><span className="muted">The latest {desk.answered.length}</span></div>
          <ul className="my-reqs">
            {desk.answered.map((r) => (
              <li key={r.id} className={`client-req ${r.status}`}>
                <span className="circle xs dark"><Icon name={r.status === 'accepted' ? 'check' : 'x'} size={14} /></span>
                <span className="req-main">
                  <b>{r.name}</b>
                  <span>{r.company} · {r.status === 'accepted' ? `became ${(r.project_id && byId.get(r.project_id)?.name) || 'a project'}` : 'declined'}
                    {r.decided_by_name ? ` by ${firstName(r.decided_by_name)}` : ''}{r.decided_at ? ` · ${fmtStamp(r.decided_at, tz)}` : ''}</span>
                  {r.decision_note && <span className="req-reason">“{r.decision_note}”</span>}
                </span>
                <span className="req-side"><span className={r.status === 'accepted' ? 'chip accent' : 'chip'}>{r.status === 'accepted' ? 'Accepted' : 'Declined'}</span></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {adding && <AddClient projects={desk.projects} onClose={() => setAdding(false)} />}
      {editing && <EditClient c={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function ClientRow({ c, projects, byId, onEdit }: { c: Client; projects: Project[]; byId: Map<number, Project>; onEdit: () => void }) {
  const [pending, run] = useRun();
  const [confirmOff, setConfirmOff] = useState(false);
  return (
    <tr className={`${!c.active ? 'off' : ''}${pending ? ' busy' : ''}`}>
      <td><span className="person-cell"><Avatar name={c.name} size={34} /><span><b>{c.name}</b><span className="muted">@{c.username}</span></span></span></td>
      <td>{c.company}</td>
      <td className="wrap">
        <span className="client-projects">
          {c.projects.map((id) => byId.get(id)).filter((p): p is Project => !!p).map((p) => <span key={p.id} className="chip">{p.name}</span>)}
          <Select label={`Projects ${c.company} follows`} value="" disabled={pending || !c.active} minWidth={260}
            placeholder={c.projects.length ? 'Change…' : '+ Give a project…'} options={projectOptions(projects, c.projects)}
            onChange={(v) => run(() => setClientProject(c.id, Number(v), !c.projects.includes(Number(v))))} />
        </span>
      </td>
      <td>
        {c.active ? (confirmOff
          ? <button type="button" className="btn dark sm" autoFocus onBlur={() => setConfirmOff(false)} onClick={() => run(() => updateClientAccount(c.id, { active: false }))}>Deactivate?</button>
          : <button type="button" className="chip solid" onClick={() => setConfirmOff(true)} title="Deactivate: they can no longer sign in">Active</button>)
          : <button type="button" className="chip" onClick={() => run(() => updateClientAccount(c.id, { active: true }))} title="Reactivate">Deactivated · undo</button>}
      </td>
      <td><button type="button" className="circle sm" onClick={onEdit} aria-label={`Edit ${c.name}`} title="Edit or reset password"><Icon name="edit" size={15} /></button></td>
    </tr>
  );
}

/** One waiting request: accept it as a new project (named like the request) or as one that exists, or decline it with a note. */
function AskRow({ r, projects, tz }: { r: Ask; projects: Project[]; tz: string }) {
  const [pending, run] = useRun();
  const [mode, setMode] = useState<'accept' | 'decline' | null>(null);
  const [asNew, setAsNew] = useState(true);
  const [name, setName] = useState(r.name);
  const [projectId, setProjectId] = useState('');
  const [note, setNote] = useState('');
  const first = firstName(r.client_name);
  const accept = () => {
    if (!asNew && !projectId) return toast('Pick the project it belongs to.', true);
    run(() => decideRequest(r.id, { decision: 'accept', ...(asNew ? { name } : { projectId: Number(projectId) }), note }));
  };
  return (
    <li className="req client-ask">
      <Avatar name={r.client_name} size={40} />
      <span className="req-main">
        <b>{r.name}</b>
        <span className="req-what"><span className="kind-tag"><Icon name="briefcase" size={13} />{r.company}</span>{r.client_name}{r.wanted_by ? ` · wanted by ${fmtDateShort(r.wanted_by)}` : ''}</span>
        <span className="req-reason">{r.details}</span>
        <span className="req-meta">Asked {fmtStamp(r.created_at, tz)}</span>
      </span>
      <div className="decide">
        {mode === 'accept' && (
          <>
            <div className="seg wide" role="radiogroup" aria-label="Accept as">
              <button type="button" role="radio" aria-checked={asNew} className={asNew ? 'on' : ''} onClick={() => setAsNew(true)}>New project</button>
              <button type="button" role="radio" aria-checked={!asNew} className={!asNew ? 'on' : ''} onClick={() => setAsNew(false)}>Existing project</button>
            </div>
            {asNew
              ? <label className="field"><span>Project name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
              : <label className="field"><span>Project</span><Select label="Project" value={projectId} onChange={setProjectId} placeholder="Pick a project…" minWidth={260}
                  options={projects.filter((p) => !p.archived).map((p) => ({ value: String(p.id), label: p.name, hint: p.client ?? kindLabel(p.kind) }))} /></label>}
          </>
        )}
        {mode && (
          <label className="field"><span>Note to {first} <small className="muted">{mode === 'decline' ? 'needed to decline' : 'optional'}</small></span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} autoFocus={mode === 'decline'} />
          </label>
        )}
        <span className="row-gap wrap">
          {mode !== 'decline' && (
            <button type="button" className="btn dark sm" disabled={pending || (mode === 'accept' && asNew && !name.trim())} onClick={() => (mode === 'accept' ? accept() : setMode('accept'))}>
              {pending && mode === 'accept' ? <Spinner /> : <Icon name="check" size={15} />}{mode === 'accept' ? 'Accept request' : 'Accept'}
            </button>
          )}
          {mode !== 'accept' && (
            <button type="button" className="btn ghost sm" disabled={pending || (mode === 'decline' && !note.trim())}
              onClick={() => (mode === 'decline' ? run(() => decideRequest(r.id, { decision: 'decline', note })) : setMode('decline'))}>
              {pending && mode === 'decline' ? <Spinner /> : <Icon name="x" size={15} />}{mode === 'decline' ? 'Send decline' : 'Decline'}
            </button>
          )}
          {mode && <button type="button" className="btn ghost sm" disabled={pending} onClick={() => setMode(null)}>Cancel</button>}
        </span>
      </div>
    </li>
  );
}

function AddClient({ projects, onClose }: { projects: Project[]; onClose: () => void }) {
  const [pending, run] = useRun();
  const [f, setF] = useState({ name: '', company: '', username: '', password: randomPassword() });
  const [picked, setPicked] = useState<number[]>([]);
  const [touched, setTouched] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v, ...(k === 'name' && !touched ? { username: toUsername(v) } : {}) }));
  const [closing, close] = useModalClose(onClose);
  return (
    <Modal title="Add a client" onClose={close} closing={closing}>
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); run(() => createClientAccount({ ...f, projectIds: picked }), (r) => r.ok && close()); }}>
        <label className="field"><span>Contact person</span><input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={80} required autoFocus /></label>
        <label className="field"><span>Company</span><input value={f.company} onChange={(e) => set('company', e.target.value)} maxLength={80} required /></label>
        <label className="field"><span>Username (they sign in with Client on the sign-in page)</span>
          <input value={f.username} onChange={(e) => { setTouched(true); set('username', e.target.value.toLowerCase()); }} pattern="[a-z0-9._\-]{3,32}"
            title="3–32 lowercase letters, numbers, dots, dashes or underscores" required spellCheck={false} autoCapitalize="none" />
        </label>
        <label className="field"><span>Projects they follow <small className="muted">optional, can be given later</small></span>
          <Select label="Projects they follow" value="" minWidth={260} placeholder={picked.length ? `${plural(picked.length, 'project')} picked` : 'Pick projects…'}
            options={projectOptions(projects, picked)} onChange={(v) => setPicked((l) => (l.includes(Number(v)) ? l.filter((x) => x !== Number(v)) : [...l, Number(v)]))} />
        </label>
        <PasswordField value={f.password} onChange={(v) => set('password', v)} />
        <button className="btn dark" disabled={pending}>{pending ? <><Spinner /> Adding…</> : 'Add client'}</button>
      </form>
    </Modal>
  );
}

function EditClient({ c, onClose }: { c: Client; onClose: () => void }) {
  const [pending, run] = useRun();
  const [name, setName] = useState(c.name);
  const [company, setCompany] = useState(c.company);
  const [pw, setPw] = useState('');
  const [closing, close] = useModalClose(onClose);
  const same = name.trim() === c.name && company.trim() === c.company;
  return (
    <Modal title={`Edit ${c.name}`} onClose={close} closing={closing}>
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); run(() => updateClientAccount(c.id, { name, company }), (r) => r.ok && close()); }}>
        <label className="field"><span>Contact person</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
        <label className="field"><span>Company</span><input value={company} onChange={(e) => setCompany(e.target.value)} maxLength={80} required /></label>
        <button className="btn dark" disabled={pending || same}>Save</button>
      </form>
      <hr />
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); run(() => updateClientAccount(c.id, { password: pw }), (r) => r.ok && close()); }}>
        <PasswordField value={pw} onChange={setPw} />
        <button className="btn ghost" disabled={pending || pw.length < 8}><Icon name="key" size={16} />Reset password</button>
      </form>
    </Modal>
  );
}
