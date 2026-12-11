// A project's modules, team and client conversation: the read-only pieces both the client portal and the staff project page
// (/projects/[id]) show. The staff editors live in project-ui.tsx.
import type { ReactNode } from 'react';
import type { ModuleView, NoteView, TeamMember } from '@/lib/data';
import { fmtDateShort, fmtStamp, moduleLabel, modulesPercent, plural } from '@/lib/format';
import type { ModuleStatus } from '@/lib/types';
import { Avatar, Icon, Progress } from './views';

const STATUS_CHIP: Record<ModuleStatus, string> = { planned: 'chip', building: 'chip live', testing: 'chip live', done: 'chip accent', on_hold: 'chip off' };
export function ModuleStatusChip({ status }: { status: ModuleStatus }) {
  return <span className={`${STATUS_CHIP[status]} mod-chip`}>{status === 'done' && <Icon name="check" size={13} />}{moduleLabel(status)}</span>;
}

/** "4 of 9 modules done · 62%". */
export const moduleTally = (modules: { status: ModuleStatus; progress: number }[]) =>
  `${modules.filter((m) => m.status === 'done').length} of ${plural(modules.length, 'module')} done · ${modulesPercent(modules)}%`;

/** One module: what it is, who is in charge, when it is due, its status and progress. `actions` are the staff controls. */
export function ModuleInfo({ m, today, actions, hideOwner = false }: { m: ModuleView; today: string; actions?: ReactNode; hideOwner?: boolean }) {
  const late = !!m.due_on && m.due_on < today && m.status !== 'done';
  return (
    <li className={`mod-row ${m.status}`}>
      <span className="mod-main">
        <b>{m.name}</b>
        {m.details && <span className="mod-details">{m.details}</span>}
        <span className="mod-meta">
          {hideOwner ? null : m.owner
            ? <span className="mod-owner"><Avatar name={m.owner.name} src={m.owner.avatar_url} size={22} /><span><small>In charge</small> {m.owner.name}</span></span>
            : <span className="mod-owner none">Nobody in charge yet</span>}
          {m.due_on && <span className={`mod-due${late ? ' late' : ''}`}><Icon name="calendar" size={13} />{late ? 'Was due' : 'Due'} {fmtDateShort(m.due_on)}</span>}
        </span>
      </span>
      <span className="mod-side">
        <ModuleStatusChip status={m.status} />
        <span className="mod-pct"><Progress value={m.progress / 100} label={`${m.name}: ${m.progress}%`} /><em>{m.progress}%</em></span>
      </span>
      {actions}
    </li>
  );
}

/** Everyone on the project: leads first, each with their role and the modules they are in charge of. */
export function TeamList({ team, actions }: { team: TeamMember[]; actions?: (t: TeamMember) => ReactNode }) {
  return (
    <ul className="team-list">
      {team.map((t) => (
        <li key={t.id}>
          <Avatar name={t.name} src={t.avatar_url} size={40} />
          <span className="team-who">
            <b>{t.name}</b>
            <span>{t.role || 'On the project'}</span>
            {t.owns.length > 0 && <span className="team-owns"><small>In charge of</small> {t.owns.join(', ')}</span>}
          </span>
          {t.lead && <span className="chip solid">Lead</span>}
          {actions?.(t)}
        </li>
      ))}
    </ul>
  );
}

/** The conversation between White Matrix and the client, oldest first; the viewer's own notes sit on the right. */
export function NotesThread({ notes, tz, empty }: { notes: NoteView[]; tz: string; empty: string }) {
  return notes.length ? (
    <ol className="note-thread">
      {notes.map((n) => (
        <li key={n.id} className={`note${n.mine ? ' mine' : ''}${n.fromClient ? ' client' : ''}`}>
          <span className="note-head">{!n.fromClient && <Avatar name={n.who} src={n.avatar} size={22} />}<b>{n.mine ? 'You' : n.who}</b><time>{fmtStamp(n.created_at, tz)}</time></span>
          <p>{n.body}</p>
        </li>
      ))}
    </ol>
  ) : <p className="empty sm">{empty}</p>;
}
