import Link from 'next/link';
import type { LeadProjectProgress } from '@/lib/data';
import { fmtDateShort, fmtStamp, moduleLabel } from '@/lib/format';
import { Progress } from './views';

export function TeamProjectProgress({ progress, today, tz }: { progress: LeadProjectProgress | null; today: string; tz: string }) {
  if (!progress) return null;
  return <section className="card span-all">
    <div className="card-head"><h2>Team project progress</h2><span className="muted">Reported task progress</span></div>
    {!progress.total ? <p className="empty sm">No team tasks assigned yet. Open a team project to assign work.</p> : <>
      <div className="head-chips">
        <span className="chip solid">{progress.percent}% of tasks complete</span>
        <span className="chip live">{progress.working} in progress</span>
        <span className="chip">{progress.pending} not started</span>
        <span className="chip">{progress.testing} testing</span>
        <span className="chip">{progress.held} on hold</span>
        <span className="chip accent">{progress.completed} done</span>
        {progress.overdue > 0 && <span className="chip off">{progress.overdue} overdue</span>}
      </div>
      <Progress value={progress.percent / 100} label={`Team project work: ${progress.percent}%`} />
      <div className="table-wrap"><table className="table">
        <thead><tr><th>Team member</th><th>Progress</th><th>In progress</th><th>Not started</th><th>Testing / on hold</th><th>Done</th><th>Overdue</th></tr></thead>
        <tbody>{progress.members.map((m) => <tr key={m.id}>
          <td><b>{m.name}</b>{!m.total && <div className="muted">No tasks assigned</div>}</td>
          <td>{m.total ? `${m.percent}%` : '—'}</td><td>{m.working}</td><td>{m.pending}</td><td>{m.testing} / {m.held}</td><td>{m.completed}/{m.total}</td><td>{m.overdue}</td>
        </tr>)}</tbody>
      </table></div>
      <details className="more"><summary>View {progress.total} team tasks</summary>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Task</th><th>Assigned to</th><th>Status</th><th>Progress</th><th>Due</th><th>Last task update</th></tr></thead>
          <tbody>{[...progress.tasks].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999')).map((task) => <tr key={task.id}>
            <td><Link href={`/projects/${task.projectId}`}><b>{task.name}</b></Link><div className="muted">{task.projectName}</div></td>
            <td>{task.ownerName}</td><td>{moduleLabel(task.status)}</td><td>{task.progress}%</td>
            <td>{task.due_on ? <span className={task.status !== 'done' && task.due_on < today ? 'mod-due late' : ''}>{fmtDateShort(task.due_on)}{task.status !== 'done' && task.due_on < today ? ' · Overdue' : ''}</span> : '—'}</td>
            <td>{fmtStamp(task.updated_at, tz)}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
    </>}
  </section>;
}
