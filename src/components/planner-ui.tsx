'use client';
// The tech leads' week planner: Monday to Saturday side by side on one hour axis, blocks across their projects, a glance at
// where the week's time goes, their projects' open modules to plan from, and one modal to add, move or change a block.
// Also the Team page's "Today's plan".
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { addBlock, copyWeek, deleteBlock, tickBlock, updateBlock } from '@/app/actions';
import type { Planner, PlanProject } from '@/lib/data';
import { BLOCK_KINDS, addDays, blockLabel, fmtDateShort, minDur, minHhmm, minText, moduleLabel, toMin } from '@/lib/format';
import type { BlockKind, PlanBlock } from '@/lib/types';
import { Modal, Spinner, useModalClose } from './client';
import { Select, TimeField, type Choice } from './pickers';
import { useRun } from './sprint-ui';
import { Icon } from './views';

const KIND_ICON: Record<BlockKind, string> = { focus: 'code', meeting: 'users', review: 'eye', admin: 'note', break: 'heart' };

/** Minutes after midnight in the company timezone, every 30 s; -1 on the server. */
const nowIn = (tz: string) => toMin(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()));
const tick = (cb: () => void) => { const t = setInterval(cb, 30_000); return () => clearInterval(t); };
const useNow = (tz: string) => useSyncExternalStore(tick, () => nowIn(tz), () => -1);

const overlaps = (blocks: PlanBlock[], s: number, e: number, self?: number) => blocks.some((b) => b.id !== self && b.starts < e && b.ends > s);
/** The first free hour at or after `from` (on the half hour), or the first free half hour; null when the day is full. */
function freeSlot(blocks: PlanBlock[], from: number) {
  for (const len of [60, 30]) for (let s = Math.ceil(from / 30) * 30; s + len <= 1440; s += 30) if (!overlaps(blocks, s, s + len)) return { starts: s, ends: s + len };
  return null;
}
/** Where a block starting at `m` can run to: an hour, cut short by the next block. */
const freeEnd = (blocks: PlanBlock[], m: number) => Math.min(m + 60, ...blocks.filter((b) => b.starts >= m + 30).map((b) => b.starts));

type Draft = { block: PlanBlock | null; day: string; starts: number; ends: number; title?: string; projectId?: number | null; kind?: BlockKind };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const sumMin = (bs: PlanBlock[]) => bs.reduce((n, b) => n + b.ends - b.starts, 0);

export function WeekPlanner({ data, mon, today, tz }: { data: Planner; mon: string; today: string; tz: string }) {
  const now = useNow(tz);
  const days = DOW.map((_, i) => addDays(mon, i));
  const liveDay = now >= 0 && days.includes(today) ? today : null;
  const nowShown = liveDay && now >= 6 * 60 ? now : null; // a late night doesn't pull in the small hours
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, run] = useRun();
  const scroller = useRef<HTMLDivElement>(null);
  const { blocks, projects, off } = data;
  const name = new Map(projects.map((p) => [p.id, p.name]));
  const on = (d: string) => blocks.filter((b) => b.day === d);

  // a phone opens on today's column
  useEffect(() => {
    const el = scroller.current, col = el?.querySelector<HTMLElement>('.wkp-head.today');
    if (el && col && el.scrollWidth > el.clientWidth) el.scrollLeft = col.offsetLeft - 52;
  }, []);

  /** A new block in the first free hour: from now today, else from the first working day still ahead in this week. */
  const fresh = (pre: Partial<Draft> = {}) => {
    const from = days.filter((d) => d >= (liveDay ?? (today < mon ? mon : today)));
    for (const d of from.length ? from : days) {
      const slot = freeSlot(on(d), d === liveDay ? now : 9 * 60);
      if (slot && slot.ends <= 22 * 60) return setDraft({ block: null, day: d, ...slot, ...pre });
    }
  };

  // the hours shown: 8 AM to 8 PM, stretched to fit every block and the current time
  const lo = Math.min(8 * 60, ...blocks.map((b) => Math.floor(b.starts / 60) * 60), ...(nowShown !== null ? [Math.floor(nowShown / 60) * 60] : []));
  const hi = Math.max(20 * 60, ...blocks.map((b) => Math.ceil(b.ends / 60) * 60), ...(nowShown !== null ? [Math.min(1440, Math.ceil((nowShown + 1) / 60) * 60)] : []));
  const hours = Array.from({ length: (hi - lo) / 60 }, (_, i) => lo + i * 60);

  const work = blocks.filter((b) => b.kind !== 'break');
  const planned = sumMin(work), focus = sumMin(blocks.filter((b) => b.kind === 'focus'));
  const done = blocks.filter((b) => b.done).length;
  const perProject = [...work.reduce((m, b) => m.set(b.project_id, (m.get(b.project_id) ?? 0) + b.ends - b.starts), new Map<number | null, number>())]
    .sort((a, b) => b[1] - a[1]);
  const perDay = days.map((d) => sumMin(on(d).filter((b) => b.kind !== 'break')));
  const busiest = Math.max(60, ...perDay);
  const todays = liveDay ? on(liveDay) : [];
  const current = todays.find((b) => b.starts <= now && b.ends > now) ?? null;
  const next = todays.find((b) => b.starts > now && !b.done) ?? null;

  return (
    <>
      <section className="card span-all wkp-card">
        <div className="card-head">
          <h2>{fmtDateShort(mon)} – {fmtDateShort(days[5])}</h2>
          <span className="plan-head-right">
            {blocks.length > 0 && <span className="muted">{minDur(planned)} planned · {done} of {blocks.length} done</span>}
            <button type="button" className="btn dark sm" onClick={() => fresh()}><Icon name="plus" size={15} />Add block</button>
          </span>
        </div>
        {blocks.length === 0 && (
          <div className="plan-empty">
            <p>Nothing planned this week yet. Tap any hour on any day to block time, or plan from your projects below.</p>
            {data.copyFrom && (
              <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => copyWeek(data.copyFrom!, mon))}>
                {pending ? <Spinner /> : <Icon name="history" size={15} />}Copy the week of {fmtDateShort(data.copyFrom)}
              </button>
            )}
          </div>
        )}
        <div className="wkp-scroll" ref={scroller}>
          <div className="wkp" style={{ '--hours': hours.length } as CSSProperties}>
            <span className="wkp-corner" aria-hidden="true" />
            {days.map((d, i) => {
              const mine = on(d), o = off[d];
              return (
                <div key={d} className={`wkp-head${d === today ? ' today' : ''}${d < today ? ' past' : ''}${o?.away ? ' away' : ''}`}>
                  <span className="wkp-dow">{DOW[i]}</span>
                  <b className="wkp-num">{Number(d.slice(8))}</b>
                  <small>{mine.length ? `${minDur(perDay[i]) || '0 m'} · ${mine.filter((b) => b.done).length}/${mine.length}` : 'Free'}</small>
                  {o && <em title={o.label}>{o.label}</em>}
                </div>
              );
            })}
            <ol className="plan-hours" aria-hidden="true">
              {hours.map((h) => <li key={h}><span>{minText(h).replace(':00', '')}</span></li>)}
            </ol>
            {days.map((d, i) => {
              const mine = on(d), o = off[d];
              return (
                <div key={d} className={`plan-track wkp-col${d === today ? ' today' : ''}${o?.away ? ' away' : ''}`} role="group" aria-label={`${DOW[i]} ${fmtDateShort(d)}`}>
                  {hours.flatMap((h) => [h, h + 30]).map((m) => (
                    <button key={m} type="button" className="plan-slot" style={{ '--at': (m - lo) / 60 } as CSSProperties}
                      aria-label={`Plan ${DOW[i]} ${minText(m)}`} disabled={overlaps(mine, m, m + 30)}
                      onClick={() => setDraft({ block: null, day: d, starts: m, ends: Math.min(1440, freeEnd(mine, m)) })} />
                  ))}
                  {mine.map((b) => (
                    <div key={b.id} className={`plan-block kind-${b.kind}${b.done ? ' done' : ''}${current?.id === b.id ? ' now' : ''}${b.ends - b.starts < 45 ? ' short' : ''}`}
                      style={{ '--at': (b.starts - lo) / 60, '--len': (b.ends - b.starts) / 60 } as CSSProperties}>
                      <button type="button" className="plan-block-main" onClick={() => setDraft({ block: b, day: b.day, starts: b.starts, ends: b.ends })}
                        aria-label={`${b.title}, ${DOW[i]} ${minText(b.starts)} to ${minText(b.ends)}${b.done ? ', done' : ''}. Edit`}>
                        <span className="plan-block-time">{minText(b.starts)} – {minText(b.ends)}</span>
                        <b>{b.title}</b>
                        <span className="plan-block-meta">
                          <span className="plan-kind"><Icon name={KIND_ICON[b.kind]} size={12} />{blockLabel(b.kind)}</span>
                          {b.project_id && name.get(b.project_id) && <span className="plan-proj">{name.get(b.project_id)}</span>}
                        </span>
                      </button>
                      <button type="button" className={`plan-tick${b.done ? ' on' : ''}`} aria-pressed={b.done} aria-label={b.done ? `Mark ${b.title} not done` : `Mark ${b.title} done`}
                        disabled={pending} onClick={() => run(() => tickBlock(b.id, !b.done))}>
                        <Icon name="check" size={13} />
                      </button>
                    </div>
                  ))}
                  {d === liveDay && nowShown !== null && nowShown < hi && <span className="plan-now" style={{ '--at': (nowShown - lo) / 60 } as CSSProperties} aria-hidden="true"><i>{minText(nowShown)}</i></span>}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <div className="plan-grid wkp-below">
        <section className="card plan-glance">
          <div className="card-head"><h2>Week at a glance</h2>{liveDay && <span className="chip live">This week</span>}</div>
          {liveDay && (current || next) && (
            <div className="plan-up">
              {current && <p><small>Now</small><b>{current.title}</b><span>until {minText(current.ends)}</span></p>}
              {next && <p><small>Next today</small><b>{next.title}</b><span>at {minText(next.starts)}</span></p>}
            </div>
          )}
          <dl className="plan-stats">
            <div><dt>Planned</dt><dd>{planned ? minDur(planned) : '–'}</dd></div>
            <div><dt>Deep work</dt><dd>{focus ? minDur(focus) : '–'}</dd></div>
            <div><dt>Done</dt><dd>{blocks.length ? `${done}/${blocks.length}` : '–'}</dd></div>
          </dl>
          <ul className="wkp-bars" aria-label="Hours planned each day">
            {days.map((d, i) => (
              <li key={d} className={d === today ? 'today' : ''}>
                <i style={{ '--h': `${Math.round((perDay[i] / busiest) * 100)}%` } as CSSProperties} />
                <span>{DOW[i]}</span><em>{perDay[i] ? minDur(perDay[i]) : '–'}</em>
              </li>
            ))}
          </ul>
          {perProject.length > 0 && (
            <ul className="plan-split">
              {perProject.map(([id, m]) => (
                <li key={id ?? 0}>
                  <span>{id ? name.get(id) ?? 'A past project' : 'No project'}</span>
                  <i style={{ '--w': `${Math.round((m / planned) * 100)}%` } as CSSProperties} />
                  <em>{minDur(m)}</em>
                </li>
              ))}
            </ul>
          )}
        </section>
        <ProjectsToPlan projects={projects} day={liveDay ?? mon} onPlan={(projectId, title) => fresh({ projectId, title, kind: 'focus' })} />
      </div>

      {draft && <BlockModal key={draft.block?.id ?? 'new'} draft={draft} days={days} projects={projects} blocks={blocks} onClose={() => setDraft(null)} />}
    </>
  );
}

function ProjectsToPlan({ projects, day, onPlan }: { projects: PlanProject[]; day: string; onPlan: (projectId: number, title: string) => void }) {
  return (
    <section className="card plan-projects">
      <div className="card-head"><h2>Your projects</h2><span className="muted">Plan time for what’s due</span></div>
      {projects.length ? (
        <ul className="plan-proj-list">
          {projects.map((p) => (
            <li key={p.id}>
              <div className="plan-proj-head">
                <Link href={`/projects/${p.id}`} className="proj-link"><b>{p.name}</b></Link>
                <button type="button" className="chip" onClick={() => onPlan(p.id, p.name)}><Icon name="plus" size={13} />Plan time</button>
              </div>
              {p.modules.length ? (
                <ul className="plan-mods">
                  {p.modules.slice(0, 3).map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => onPlan(p.id, m.name)} aria-label={`Plan time for ${m.name}`}>
                        <span>{m.name}</span>
                        <small className={m.due_on && m.due_on < day ? 'late' : ''}>
                          {moduleLabel(m.status)} · {m.progress}%{m.due_on ? ` · ${m.due_on < day ? 'was due' : 'due'} ${fmtDateShort(m.due_on)}` : ''}
                        </small>
                      </button>
                    </li>
                  ))}
                  {p.modules.length > 3 && <li className="muted plan-more">+{p.modules.length - 3} more</li>}
                </ul>
              ) : <p className="muted plan-none">No open modules</p>}
            </li>
          ))}
        </ul>
      ) : <p className="empty sm">No projects picked yet. Pick yours on the Incentive sprint page and they show up here.</p>}
    </section>
  );
}

function BlockModal({ draft, days, projects, blocks, onClose }: { draft: Draft; days: string[]; projects: PlanProject[]; blocks: PlanBlock[]; onClose: () => void }) {
  const [closing, close] = useModalClose(onClose);
  const [pending, run] = useRun();
  const b = draft.block;
  const [day, setDay] = useState(draft.day);
  const [title, setTitle] = useState(b?.title ?? draft.title ?? '');
  const [kind, setKind] = useState<BlockKind>(b?.kind ?? draft.kind ?? 'focus');
  const [projectId, setProjectId] = useState(String(b?.project_id ?? draft.projectId ?? ''));
  const [from, setFrom] = useState(minHhmm(draft.starts));
  const [to, setTo] = useState(minHhmm(Math.min(draft.ends, 1435)));
  const [note, setNote] = useState(b?.note ?? '');
  const [sure, setSure] = useState(false);
  const s = toMin(from), e = toMin(to);
  const clash = e > s && overlaps(blocks.filter((x) => x.day === day), s, e, b?.id);
  const choices: Choice[] = [{ value: '', label: 'No project', icon: 'note' }, ...projects.map((p) => ({ value: String(p.id), label: p.name, icon: 'briefcase' }))];
  if (b?.project_id && !projects.some((p) => p.id === b.project_id)) choices.push({ value: String(b.project_id), label: 'A past project', icon: 'briefcase' });
  const payload = { day, starts: s, ends: e, title, kind, projectId: projectId ? Number(projectId) : null, note: note || null };
  return (
    <Modal title={b ? 'Edit block' : 'Plan a block'} onClose={close} closing={closing} className="plan-modal">
      <form className="stack-form" onSubmit={(ev) => {
        ev.preventDefault();
        run(() => (b ? updateBlock(b.id, payload) : addBlock(payload)), (r) => r.ok && close());
      }}>
        <fieldset disabled={pending} className="deal-fields">
          <label className="field"><span>What</span><input value={title} onChange={(ev) => setTitle(ev.target.value)} maxLength={120} required autoFocus={!b} placeholder="Review the payments module" /></label>
          <div className="field"><span>Kind of time</span>
            <div className="seg stage-seg" role="radiogroup" aria-label="Kind of time">
              {BLOCK_KINDS.map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{blockLabel(k)}</button>)}
            </div>
          </div>
          <div className="field"><span>Day</span>
            <div className="seg stage-seg" role="radiogroup" aria-label="Day">
              {days.map((d, i) => <button key={d} type="button" role="radio" aria-checked={day === d} className={day === d ? 'on' : ''} onClick={() => setDay(d)}>{DOW[i]} {Number(d.slice(8))}</button>)}
            </div>
          </div>
          <div className="mod-form-row">
            <label className="field"><span>From</span><TimeField label="From" value={from} onChange={setFrom} /></label>
            <label className="field"><span>To</span><TimeField label="To" value={to} onChange={setTo} /></label>
          </div>
          {e - s >= 5 ? <p className={`plan-len${clash ? ' bad' : ''}`}>{clash ? 'That overlaps another block. Move one of them.' : minDur(e - s)}</p>
            : <p className="plan-len bad">The end has to be after the start.</p>}
          <label className="field"><span>Project</span><Select label="Project" value={projectId} onChange={setProjectId} options={choices} /></label>
          <label className="field"><span>Note <small className="muted">optional</small></span><textarea value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={500} rows={2} placeholder="Links, who’s in the meeting, what done looks like" /></label>
        </fieldset>
        <button className="btn dark" disabled={pending || !title.trim() || e - s < 5 || clash}>
          {pending ? <><Spinner />Saving…</> : b ? 'Save' : <><Icon name="plus" size={16} />Add to the plan</>}
        </button>
      </form>
      {b && (
        <div className="deal-actions">
          <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => tickBlock(b.id, !b.done), (r) => r.ok && close())}>
            <Icon name="check" size={14} />{b.done ? 'Mark not done' : 'Mark done'}
          </button>
          {sure
            ? <button type="button" className="btn dark sm" autoFocus disabled={pending} onBlur={() => !pending && setSure(false)} onClick={() => run(() => deleteBlock(b.id), (r) => r.ok && close())}><Icon name="trash" size={14} />Remove block?</button>
            : <button type="button" className="btn ghost sm" onClick={() => setSure(true)}><Icon name="trash" size={14} />Remove</button>}
        </div>
      )}
    </Modal>
  );
}

/** The Team page's card: what's on now, what's next and how much of today's plan is done. */
export function TodayPlan({ blocks, tz }: { blocks: (PlanBlock & { project: { name: string } | null })[]; tz: string }) {
  const now = useNow(tz);
  const current = now >= 0 ? blocks.find((b) => b.starts <= now && b.ends > now) : undefined;
  const next = now >= 0 ? blocks.find((b) => b.starts > now && !b.done) : blocks.find((b) => !b.done);
  const done = blocks.filter((b) => b.done).length;
  return (
    <section className="card plan-today span-all">
      <div className="card-head">
        <h2><Icon name="calendar" size={18} /> Today’s plan</h2>
        <Link className="chip" href="/plan">Week planner <Icon name="arrow" size={13} /></Link>
      </div>
      {blocks.length ? (
        <>
          <div className="plan-up">
            {current ? <p><small>Now</small><b>{current.title}</b><span>until {minText(current.ends)}{current.project ? ` · ${current.project.name}` : ''}</span></p>
              : <p><small>Now</small><b>Free</b><span>nothing blocked right now</span></p>}
            {next && <p><small>Next</small><b>{next.title}</b><span>at {minText(next.starts)}{next.project ? ` · ${next.project.name}` : ''}</span></p>}
          </div>
          <div className="plan-today-foot">
            <span className="muted">{done} of {blocks.length} done</span>
            <span className="plan-dots" aria-hidden="true">{blocks.map((b) => <i key={b.id} className={b.done ? 'on' : ''} />)}</span>
          </div>
        </>
      ) : <p className="empty sm">Nothing planned yet. <Link href="/plan">Block out your day</Link> across your projects.</p>}
    </section>
  );
}
