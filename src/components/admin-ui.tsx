'use client';
// Super admin editors: teams (grouped by division, who leads, who is in) and people (accounts, positions, passwords).
import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { createPerson, createTeam, deleteTeam, removePerson, updatePerson, updateTeam } from '@/app/actions';
import type { Directory } from '@/lib/data';
import { DIVISIONS, divisionName, divisionShort, isMemberRole, personLabel, plural } from '@/lib/format';
import type { ActionResult, Division, Role } from '@/lib/types';
import { AvatarEditor, Modal, Spinner, toast, useModalClose } from './client';
import { Select } from './pickers';
import { Avatar, DivisionBadge, Icon } from './views';

type User = Directory['users'][number];
type Team = Directory['teams'][number];

function useRun() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>, after?: (r: ActionResult) => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) toast(r.error, true); else if (r.message) toast(r.message);
        after?.(r);
      } catch {
        toast('Something went wrong. Try again.', true);
      }
    });
  return [pending, run] as const;
}

/** The "is this a Tech or a BD person?" question, as two big cards. Nothing is pre-selected. */
function DivisionPicker({ value, onChange, label = 'Division' }: { value: Division | null; onChange: (d: Division) => void; label?: string }) {
  return (
    <fieldset className="div-pick">
      <legend>{label}</legend>
      {DIVISIONS.map((d) => (
        <label key={d} className={`div-option${value === d ? ' on' : ''}`}>
          <input type="radio" name={`division-${label}`} checked={value === d} onChange={() => onChange(d)} required />
          <span className="circle xs dark"><Icon name={d === 'tech' ? 'code' : 'briefcase'} size={16} /></span>
          <span><b>{divisionName(d)}</b><small>{d === 'tech' ? 'Engineering, product, design' : 'Sales, partnerships, growth'}</small></span>
        </label>
      ))}
    </fieldset>
  );
}

/* ---------------- teams ---------------- */
export function TeamsManager({ teams, users }: { teams: Team[]; users: User[] }) {
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  return (
    <>
      {DIVISIONS.map((d) => {
        const leads = users.filter((u) => u.active && u.role === 'lead' && u.division === d);
        const employees = users.filter((u) => u.active && isMemberRole(u.role) && u.division === d);
        const mine = teams.filter((t) => t.division === d);
        const loose = employees.filter((e) => !e.team_id).length;
        return (
          <section key={d} className="division-block">
            <div className="division-head">
              <h2 className="division-title">{divisionName(d)}<span className="count" aria-label={plural(mine.length, 'team')}>{mine.length}</span></h2>
              <span className="muted">{plural(leads.length, 'lead')} · {plural(employees.length, 'member')}{loose ? ` · ${loose} without a team` : ''}</span>
            </div>
            <div className="grid-cards">
              <NewTeam division={d} leads={leads} />
              {mine.map((t) => <TeamCard key={t.id} team={t} leads={leads} employees={employees} teamName={teamName} />)}
            </div>
          </section>
        );
      })}
    </>
  );
}

function LeadSelect({ value, leads, onChange, disabled, teamId }: { value: string; leads: User[]; onChange: (v: string) => void; disabled?: boolean; teamId?: number }) {
  return (
    <Select label="Team lead" value={value} onChange={onChange} disabled={disabled}
      options={[{ value: '', label: 'No lead', icon: 'user' }, ...leads.map((l) => ({
        value: l.id, label: l.name, hint: l.leads_team && l.leads_team_id !== teamId ? `leads ${l.leads_team}` : undefined, avatar: { name: l.name, src: l.avatar_url },
      }))]} />
  );
}

function NewTeam({ division, leads }: { division: Division; leads: User[] }) {
  const [pending, run] = useRun();
  const [name, setName] = useState('');
  const [lead, setLead] = useState('');
  return (
    <section className="card ink new-team">
      <div className="card-head"><h2>New {divisionShort(division)} team</h2><Icon name={division === 'tech' ? 'code' : 'briefcase'} size={18} /></div>
      <form className="stack-form" onSubmit={(e) => {
        e.preventDefault();
        run(() => createTeam(name, division, lead || null), (r) => { if (r.ok) { setName(''); setLead(''); } });
      }}>
        <label className="field"><span>Team name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required placeholder={division === 'tech' ? 'e.g. Frontend' : 'e.g. Enterprise sales'} /></label>
        <label className="field"><span>{divisionShort(division)} team lead</span><LeadSelect value={lead} leads={leads} onChange={setLead} /></label>
        <button className="btn light" disabled={pending}><Icon name="plus" size={16} />{pending ? <><Spinner /> Creating…</> : 'Create team'}</button>
        {leads.length === 0 && <p className="sm muted">No {divisionShort(division)} leads yet — add one on the People page.</p>}
      </form>
    </section>
  );
}

function TeamCard({ team, leads, employees, teamName }: { team: Team; leads: User[]; employees: User[]; teamName: Map<number, string> }) {
  const [pending, run] = useRun();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(team.name);
  const [confirmDel, setConfirmDel] = useState(false);
  const others = employees.filter((e) => e.team_id !== team.id);
  const lead = leads.find((l) => l.id === team.lead_id);
  return (
    <section className={`card team-card${pending ? ' busy' : ''}`}>
      <div className="card-head">
        {editing ? (
          <form className="row-gap grow" onSubmit={(e) => { e.preventDefault(); run(() => updateTeam(team.id, { name }), (r) => r.ok && setEditing(false)); }}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoFocus aria-label="Team name" />
            <button className="btn dark sm">Save</button>
            <button type="button" className="btn ghost sm" onClick={() => { setEditing(false); setName(team.name); }}>Cancel</button>
          </form>
        ) : (
          <>
            <h2>{team.name}</h2>
            <span className="row-gap">
              <button type="button" className="icon-btn" onClick={() => setEditing(true)} aria-label={`Rename ${team.name}`} title="Rename"><Icon name="edit" size={16} /></button>
              {confirmDel
                ? <button type="button" className="btn dark sm" autoFocus onBlur={() => setConfirmDel(false)} onClick={() => run(() => deleteTeam(team.id))}>Delete team?</button>
                : <button type="button" className="icon-btn" onClick={() => setConfirmDel(true)} aria-label={`Delete ${team.name}`} title="Delete (members become unassigned)"><Icon name="trash" size={16} /></button>}
            </span>
          </>
        )}
      </div>

      <label className="lead-block">
        <span className="team-label">TEAM LEAD</span>
        <span className="lead-row">
          {lead ? <Avatar name={lead.name} size={40} src={lead.avatar_url} /> : <span className="avatar empty-av"><Icon name="user" size={18} /></span>}
          <LeadSelect value={team.lead_id ?? ''} leads={leads} teamId={team.id} disabled={pending} onChange={(v) => run(() => updateTeam(team.id, { leadId: v || null }))} />
        </span>
      </label>

      <span className="team-label">MEMBERS · {team.members.length}</span>
      {team.members.length ? (
        <ul className="member-list">
          {team.members.map((m) => (
            <li key={m.id}>
              <Avatar name={m.name} size={28} src={m.avatar_url} /><span className="grow">{m.name}</span>
              <button type="button" className="icon-btn" disabled={pending} onClick={() => run(() => updatePerson(m.id, { teamId: null }))} aria-label={`Remove ${m.name} from ${team.name}`} title="Remove from team"><Icon name="x" size={15} /></button>
            </li>
          ))}
        </ul>
      ) : <p className="empty sm">No members yet.</p>}

      <Select label={`Add a member to ${team.name}`} value="" disabled={pending || !others.length}
        placeholder={others.length ? `+ Add a ${divisionShort(team.division)} employee or intern…` : `No other ${divisionShort(team.division)} employees or interns`}
        options={others.map((e) => ({ value: e.id, label: e.name, hint: e.team_id ? `in ${teamName.get(e.team_id)}` : undefined, avatar: { name: e.name, src: e.avatar_url } }))}
        onChange={(id) => run(() => updatePerson(id, { teamId: team.id }))} />
    </section>
  );
}

/* ---------------- people ---------------- */
// Role and division change together through one "position" choice, so a person can never be half-set.
const POSITIONS = ['employee:tech', 'employee:bd', 'intern:tech', 'intern:bd', 'lead:tech', 'lead:bd', 'admin'] as const;
const positionOf = (u: Pick<User, 'role' | 'division'>) => (u.role === 'admin' ? 'admin' : `${u.role}:${u.division}`);
const positionLabel = (p: string) => { const [r, d] = p.split(':'); return personLabel(r as Role, (d as Division) ?? null); };

export const randomPassword = () => {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint32Array(12)), (n) => a[n % a.length]).join('');
};
export const toUsername = (name: string) => name.trim().toLowerCase().replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').slice(0, 32);

export function PeopleManager({ users, teams, q }: { users: User[]; teams: Team[]; q: string }) {
  const [filter, setFilter] = useState(q);
  const [role, setRole] = useState<'all' | Role | 'inactive'>('all');
  const [div, setDiv] = useState<'all' | Division>('all');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const shown = useMemo(() => users.filter((u) =>
    (role === 'all' ? true : role === 'inactive' ? !u.active : u.active && u.role === role) &&
    (div === 'all' || u.division === div) &&
    (!filter || `${u.name} ${u.username}`.toLowerCase().includes(filter.toLowerCase()))), [users, filter, role, div]);
  const count = (r: Role) => users.filter((u) => u.active && u.role === r && (div === 'all' || u.division === div)).length;

  return (
    <>
      <div className="toolbar">
        <label className="pill outline search inline"><Icon name="search" size={16} /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search name or username" aria-label="Search people" /></label>
        <nav className="seg" aria-label="Filter by division">
          {(['all', ...DIVISIONS] as const).map((d) => (
            <button key={d} type="button" className={div === d ? 'on' : ''} onClick={() => setDiv(d)} aria-pressed={div === d}>
              {d === 'all' ? 'All divisions' : divisionShort(d)}
            </button>
          ))}
        </nav>
        <nav className="seg" aria-label="Filter by role">
          {(['all', 'employee', 'intern', 'lead', 'admin', 'inactive'] as const).map((r) => (
            <button key={r} type="button" className={role === r ? 'on' : ''} onClick={() => setRole(r)} aria-pressed={role === r}>
              {r === 'all' ? 'Everyone' : r === 'inactive' ? 'Deactivated' : r === 'admin' ? `CEO ${count(r)}` : `${r === 'lead' ? 'Leads' : r === 'intern' ? 'Interns' : 'Employees'} ${count(r)}`}
            </button>
          ))}
        </nav>
        <button type="button" className="pill dark" onClick={() => setAdding(true)}><span className="circle xs light"><Icon name="plus" size={14} /></span>Add person</button>
      </div>

      <section className="card span-all">
        {shown.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Person</th><th>Division</th><th>Position</th><th>Team</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>{shown.map((u) => <PersonRow key={u.id} u={u} teams={teams} onEdit={() => setEditing(u)} />)}</tbody>
            </table>
          </div>
        ) : <p className="empty">{users.length ? 'Nobody matches.' : 'No people yet. Add your CEO, then Tech and BD leads and employees.'}</p>}
      </section>

      {adding && <AddPerson teams={teams} onClose={() => setAdding(false)} />}
      {editing && <EditPerson u={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PersonRow({ u, teams, onEdit }: { u: User; teams: Team[]; onEdit: () => void }) {
  const [pending, run] = useRun();
  const [confirmOff, setConfirmOff] = useState(false);
  const sameDivision = teams.filter((t) => t.division === u.division);
  return (
    <tr className={`${!u.active ? 'off' : ''}${pending ? ' busy' : ''}`}>
      <td>{(() => {
        const who = <><Avatar name={u.name} size={34} src={u.avatar_url} /><span><b>{u.name}</b><span className="muted">@{u.username}</span></span></>;
        return u.role === 'superadmin' ? <span className="person-cell">{who}</span>
          : <Link href={`/people/${u.id}`} className="person-cell" title={`Open ${u.name}'s profile`}>{who}</Link>;
      })()}</td>
      <td>{u.division ? <DivisionBadge d={u.division} /> : <span className="muted">Both</span>}</td>
      <td>
        <Select label={`Position of ${u.name}`} value={positionOf(u)} disabled={pending || !u.active} minWidth={190}
          options={POSITIONS.map((p) => ({ value: p, label: positionLabel(p) }))}
          onChange={(v) => {
            const [r, d] = v.split(':') as [Role, Division | undefined];
            run(() => updatePerson(u.id, d ? { role: r, division: d } : { role: r }));
          }} />
      </td>
      <td>
        {isMemberRole(u.role) ? (
          <Select label={`Team of ${u.name}`} value={String(u.team_id ?? '')} disabled={pending || !u.active} minWidth={190}
            options={[{ value: '', label: sameDivision.length ? 'No team' : `No ${divisionShort(u.division!)} teams yet` }, ...sameDivision.map((t) => ({ value: String(t.id), label: t.name }))]}
            onChange={(v) => run(() => updatePerson(u.id, { teamId: v ? Number(v) : null }))} />
        ) : u.role === 'lead' ? <span className="muted">{u.leads_team ? `Leads ${u.leads_team}` : 'Leads no team yet'}</span>
          : <span className="muted">Sees everyone</span>}
      </td>
      <td>
        {u.active ? (confirmOff
          ? <button type="button" className="btn dark sm" autoFocus onBlur={() => setConfirmOff(false)} onClick={() => run(() => updatePerson(u.id, { active: false }))}>Deactivate?</button>
          : <button type="button" className="chip solid" onClick={() => setConfirmOff(true)} title="Deactivate">Active</button>)
          : <button type="button" className="chip" onClick={() => run(() => updatePerson(u.id, { active: true }))} title="Reactivate">Deactivated · undo</button>}
      </td>
      <td><button type="button" className="circle sm" onClick={onEdit} aria-label={`Edit ${u.name}`} title="Edit name or reset password"><Icon name="edit" size={15} /></button></td>
    </tr>
  );
}

export function PasswordField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field"><span>Password</span>
      <span className="row-gap">
        <input className="grow mono" value={value} onChange={(e) => onChange(e.target.value)} minLength={8} required autoComplete="new-password" spellCheck={false} />
        <button type="button" className="btn ghost sm" onClick={() => onChange(randomPassword())}>Generate</button>
      </span>
      <small className="muted">Share it with them privately. They can change it after signing in.</small>
    </label>
  );
}

function AddPerson({ teams, onClose }: { teams: Team[]; onClose: () => void }) {
  const [pending, run] = useRun();
  const [f, setF] = useState({ name: '', username: '', role: 'employee' as Role, teamId: '', password: randomPassword() });
  const [division, setDivision] = useState<Division | null>(null);
  const [touched, setTouched] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v, ...(k === 'name' && !touched ? { username: toUsername(v) } : {}) }));
  const needsDivision = f.role !== 'admin';
  const divTeams = teams.filter((t) => t.division === division);
  const [closing, close] = useModalClose(onClose);
  return (
    <Modal title="Add a person" onClose={close} closing={closing}>
      <form className="stack-form" onSubmit={(e) => {
        e.preventDefault();
        if (needsDivision && !division) return toast('Choose Tech or Business Development.', true);
        run(() => createPerson({ ...f, division: needsDivision ? division : null, teamId: isMemberRole(f.role) && f.teamId ? Number(f.teamId) : null }), (r) => r.ok && close());
      }}>
        <label className="field"><span>Full name</span><input value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={80} required autoFocus /></label>
        <label className="field"><span>Username (used to sign in)</span><input value={f.username} onChange={(e) => { setTouched(true); set('username', e.target.value.toLowerCase()); }} pattern="[a-z0-9._\-]{3,32}" title="3–32 lowercase letters, numbers, dots, dashes or underscores" required spellCheck={false} autoCapitalize="none" /></label>
        <div className="field"><span>Role</span>
          <div className="seg wide" role="radiogroup" aria-label="Role">
            {(['employee', 'intern', 'lead', 'admin'] as const).map((r) => (
              <button key={r} type="button" role="radio" aria-checked={f.role === r} className={f.role === r ? 'on' : ''} onClick={() => set('role', r)}>
                {r === 'employee' ? 'Employee' : r === 'intern' ? 'Intern' : r === 'lead' ? 'Team lead' : 'Admin (CEO)'}
              </button>
            ))}
          </div>
        </div>
        {needsDivision && <DivisionPicker value={division} onChange={(d) => { setDivision(d); set('teamId', ''); }} label={f.role === 'lead' ? 'Which division do they lead in?' : 'Which division are they in?'} />}
        {isMemberRole(f.role) && division && (
          <label className="field"><span>{divisionShort(division)} team</span>
            <Select label={`${divisionShort(division)} team`} value={f.teamId} onChange={(v) => set('teamId', v)}
              options={[{ value: '', label: divTeams.length ? 'No team yet' : `No ${divisionShort(division)} teams yet — assign later` }, ...divTeams.map((t) => ({ value: String(t.id), label: t.name }))]} />
          </label>
        )}
        <PasswordField value={f.password} onChange={(v) => set('password', v)} />
        <button className="btn dark" disabled={pending}>{pending ? <><Spinner /> Adding…</> : 'Add person'}</button>
      </form>
    </Modal>
  );
}

function EditPerson({ u, onClose }: { u: User; onClose: () => void }) {
  const [pending, run] = useRun();
  const [name, setName] = useState(u.name);
  const [pw, setPw] = useState('');
  const [photo, setPhoto] = useState(false);
  const [sure, setSure] = useState('');
  const [closing, close] = useModalClose(onClose);
  if (photo) return <AvatarEditor userId={u.id} name={u.name} current={u.avatar_url} onClose={onClose} />;
  return (
    <Modal title={`Edit ${u.name}`} onClose={close} closing={closing}>
      <div className="edit-photo">
        <Avatar name={u.name} size={56} src={u.avatar_url} />
        <button type="button" className="btn ghost sm" onClick={() => setPhoto(true)}><Icon name="camera" size={15} />{u.avatar_url ? 'Change picture' : 'Add picture'}</button>
      </div>
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); run(() => updatePerson(u.id, { name }), (r) => r.ok && close()); }}>
        <label className="field"><span>Full name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required /></label>
        <button className="btn dark" disabled={pending || name.trim() === u.name}>Save name</button>
      </form>
      <hr />
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); run(() => updatePerson(u.id, { password: pw }), (r) => { if (r.ok) { toast(`Password reset for ${u.name}`); close(); } }); }}>
        <PasswordField value={pw} onChange={setPw} />
        <button className="btn ghost" disabled={pending || pw.length < 8}><Icon name="key" size={16} />Reset password</button>
      </form>
      <hr />
      {/* removing is final, so it waits until they are deactivated and asks for their username */}
      {u.active ? (
        <p className="remove-note muted">To remove {u.name} from SYNQ for good, deactivate them first (the Active chip in their row).</p>
      ) : (
        <form className="stack-form remove-zone" onSubmit={(e) => { e.preventDefault(); run(() => removePerson(u.id, sure), (r) => r.ok && close()); }}>
          <span className="remove-head"><Icon name="trash" size={16} />Remove permanently</span>
          <p className="muted">This deletes {u.name}&rsquo;s sign-in and every record: attendance, tasks, ratings, leave and messages. It can&rsquo;t be undone. Export first if you need their history.</p>
          <label className="field"><span>Type <b>{u.username}</b> to confirm</span>
            <input value={sure} onChange={(e) => setSure(e.target.value)} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
          </label>
          <button className="btn remove" disabled={pending || sure.trim().toLowerCase() !== u.username}>Remove {u.name}</button>
        </form>
      )}
    </Modal>
  );
}
