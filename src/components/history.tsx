// One person's record: stats, rating trend and day-by-day attendance + tasks. Used by /history and /people/[id].
import type { History } from '@/lib/data';
import { attLine, fmtStamp, fmtTimeExact, leaveLabel, personLabel } from '@/lib/format';
import { CeoMark, TaskBoard } from './client';
import { Avatar, DivisionBadge, Icon, PageHead, Segmented, Sparkline, Stars, Stat, dayLabel, rating } from './views';

export const RANGES = { Week: 7, Month: 30, Quarter: 90 } as const;
export const pickRange = (v: unknown) => (Object.entries(RANGES).find(([, n]) => String(n) === v)?.[0] ?? 'Month') as keyof typeof RANGES;

/** graderId: set when the viewer may rate this person (their team lead, the CEO for a lead, or the super admin) — tasks then get
 *  stars and notes, plus delete unless noDelete (the CEO rates leads but doesn't remove their work).
 *  reactorId: set when the viewer is the CEO or super admin — tasks then get like / dislike. */
export function HistoryView({ h, today, tz, range, basePath, title, graderId, reactorId, noDelete = false, back, children }: {
  back?: { href: string; label: string };
  h: History; today: string; tz: string; range: keyof typeof RANGES; basePath: string; title: string; graderId?: string; reactorId?: string; noDelete?: boolean; children?: React.ReactNode;
}) {
  const interactive = graderId ?? reactorId;
  const p = h.person;
  return (
    <>
      <PageHead back={back} title={title} sub={<>{personLabel(p.role, p.division)}{h.team ? ` · ${h.team.name}` : ''}{!p.active && ' · Deactivated'}</>}
        right={<Segmented active={range} items={Object.entries(RANGES).map(([label, n]) => ({ label, href: `${basePath}?days=${n}` }))} />} />
      <div className="grid-hist">
        <section className="card ink profile-card">
          <Avatar name={p.name} size={64} src={p.avatar_url} />
          <h2>{p.name}</h2>
          <span className="muted">@{p.username}</span>
          <DivisionBadge d={p.division} long />
          <div className="big-num light">{rating(h.stats.avg)}<span className="big-unit">/ 5</span></div>
          <Stars value={h.stats.avg} size={16} />
        </section>
        <section className="card">
          <div className="card-head"><h2>Summary</h2><span className="muted">Last {RANGES[range]} days</span></div>
          <div className="stat-row">
            <Stat label="Days present" value={h.stats.daysPresent} />
            <Stat label="Hours" value={Math.round(h.stats.hours)} />
            <Stat label="Tasks" value={h.stats.tasks} sub={`${h.stats.rated} rated`} />
            <Stat label="Leave" value={h.stats.leaveDays} sub={h.stats.leaveDays === 1 ? 'day' : 'days'} />
          </div>
          <span className="stat-label">Rating · 14 days</span>
          <Sparkline values={h.trend.map((d) => d.value)} />
        </section>
      </div>

      {children}

      <section className="card span-all">
        <div className="card-head"><h2>Day by day</h2><span className="muted">{h.days.length} days with activity</span></div>
        {h.days.length ? (
          <ol className="days">
            {h.days.map((d) => (
              <li key={d.date} id={`day-${d.date}`} className="day">
                <div className="day-head">
                  <b>{dayLabel(d.date, today)}</b>
                  <span className="muted" title={d.attendance ? `In ${fmtTimeExact(d.attendance.punch_in, tz)} · Out ${fmtTimeExact(d.attendance.punch_out, tz)}` : undefined}>
                    <Icon name="clock" size={14} /> {d.attendance || (!d.leave && !d.holiday) ? attLine(d.attendance, tz) : d.holiday ? 'Holiday' : 'Away'}
                  </span>
                  {d.holiday && <span className="tag leave">{d.holiday}</span>}
                  {d.leave && <span className={`tag ${d.leave === 'wfh' ? 'wfh' : 'leave'}`}>{leaveLabel(d.leave)}</span>}
                  {d.attendance?.corrected_at && <span className="tag fixed" title={`Changed by an approved correction, ${fmtStamp(d.attendance.corrected_at, tz)}`}>Corrected</span>}
                </div>
                {d.tasks.length && interactive ? (
                  <TaskBoard userId={p.id} date={d.date} tasks={d.tasks} mode={graderId ? 'lead' : 'view'} meId={interactive}
                    canAdd={false} deletable={graderId && !noDelete ? 'all' : 'none'} canReact={!!reactorId} />
                ) : d.tasks.length ? (
                  <ul className="tasks">
                    {d.tasks.map((t) => (
                      <li key={t.id} className="task">
                        <div className="task-main">
                          <span className="task-dot" aria-hidden="true" />
                          <span className="task-title">{t.title}</span>
                          {t.rating != null ? <Stars value={t.rating} size={14} /> : <span className="task-wait">Not rated</span>}
                          <CeoMark task={t} />
                        </div>
                        {t.feedback && <p className="task-note"><Icon name="note" size={13} /> {t.feedback}{t.rated_by_name && <span className="muted"> — {t.rated_by_name}</span>}</p>}
                      </li>
                    ))}
                  </ul>
                ) : d.attendance || (!d.leave && !d.holiday) ? <p className="empty sm">No tasks logged.</p> : null}
              </li>
            ))}
          </ol>
        ) : <p className="empty">Nothing recorded in this period.</p>}
      </section>
    </>
  );
}
