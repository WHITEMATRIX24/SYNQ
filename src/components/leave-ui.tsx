'use client';
// The Leave page's forms: ask for leave or WFH, ask to fix a missed punch, approve or decline, cancel; and for the CEO and the
// super admin, company holidays and WFH days, and work from home set for chosen people.
import { useState } from 'react';
import { addCompanyDays, addWfh, cancelCorrection, cancelLeave, decideCorrection, decideLeave, removeCompanyDays, removeWfh, requestCorrection, requestLeave } from '@/app/actions';
import type { LeaveDesk } from '@/lib/data';
import { BACKDATE, LEAVE_ICON as KIND_ICON, LEAVE_KINDS, addDays, dayRuns, daysBetween, firstName, fmtDateShort, fmtSpan, fmtTime, leaveDays, leaveLabel, plural } from '@/lib/format';
import type { DayKind, Holiday, LeaveKind } from '@/lib/types';
import { Spinner } from './client';
import { DateField, Select, TimeField } from './pickers';
import { useRun } from './sprint-ui';
import { Avatar, Icon } from './views';

const KIND_HINT: Record<LeaveKind, string> = { casual: 'Planned time off', sick: 'Unwell, or a doctor’s visit', half: 'Off for half the day', wfh: 'Working, from home' };
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** Ask for leave or work from home. */
export function LeaveForm({ today, approver }: { today: string; approver: string }) {
  const [pending, run] = useRun();
  const [kind, setKind] = useState<LeaveKind | null>(null);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const end = kind === 'half' ? from : endOf(from, to);
  const n = kind ? leaveDays({ kind, starts_on: from, ends_on: end }) : 0;
  const send = () => kind && run(() => requestLeave({ kind, from, to: end, reason }), (r) => { if (r.ok) { setReason(''); setKind(null); } });
  return (
    <form className="stack-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <fieldset className="div-pick kind-pick">
        <legend>What kind</legend>
        {LEAVE_KINDS.map((k) => (
          <label key={k} className={`div-option${kind === k ? ' on' : ''}${k === 'wfh' || k === 'half' ? ` ${k}` : ''}`}>
            <input type="radio" name="leave-kind" checked={kind === k} onChange={() => setKind(k)} required />
            <span className="circle xs dark"><Icon name={KIND_ICON[k]} size={16} /></span>
            <span><b>{leaveLabel(k)}</b><small>{KIND_HINT[k]}</small></span>
          </label>
        ))}
      </fieldset>
      <div className="date-pair">
        <label className="field"><span>{kind === 'half' ? 'Day' : 'From'}</span>
          <DateField label={kind === 'half' ? 'Day' : 'From'} today={today} value={from} min={addDays(today, -30)} max={addDays(today, 180)}
            range={kind === 'half' ? undefined : { from, to: end }} onChange={(v) => { setFrom(v); if (v > to) setTo(v); }} />
        </label>
        {kind !== 'half' && (
          <label className="field"><span>To</span>
            <DateField label="To" today={today} value={end} min={from} max={addDays(from, 30)} range={{ from, to: end, end: true }} onChange={setTo} />
          </label>
        )}
      </div>
      <label className="field"><span>Reason <small className="muted">optional</small></span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} placeholder={kind === 'wfh' ? 'Where you’ll work from, or why' : 'A line for your approver'} />
      </label>
      <span className="row-gap wrap form-foot">
        <button className="btn dark" disabled={pending || !kind}>{pending ? <Spinner /> : <Icon name="send" size={16} />}
          {kind ? `Ask for ${kind === 'half' ? 'a half day' : days(n)}` : 'Pick a kind'}</button>
        <span className="muted sm">{approver} approves it.</span>
      </span>
    </form>
  );
}

export type OpenDay = { date: string; start: string; second: boolean };

/** Ask to fix a forgotten punch-out (time only) or a day never punched (start and end). */
export function FixForm({ today, tz, open, closed, initial }: { today: string; tz: string; open: OpenDay[]; closed: string[]; initial: string | null }) {
  const [pending, run] = useRun();
  const first = initial && (open.some((o) => o.date === initial) || !closed.includes(initial)) ? initial : open[0]?.date ?? null;
  const [date, setDate] = useState<string | null>(first);
  const [other, setOther] = useState(!!first && !open.some((o) => o.date === first));
  const [inT, setIn] = useState('09:30');
  const [outT, setOut] = useState('18:30');
  const [reason, setReason] = useState('');
  const hit = open.find((o) => o.date === date);
  const done = !!date && !hit && closed.includes(date);
  const send = () => date && run(() => requestCorrection({ date, in: hit ? undefined : inT, out: outT, reason }), (r) => { if (r.ok) setReason(''); });
  return (
    <form className="stack-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <div className="field"><span>Which day</span>
        <div className="fix-days">
          {open.map((o) => (
            <button key={o.date} type="button" className={`fix-day${date === o.date && !other ? ' on' : ''}`} onClick={() => { setDate(o.date); setOther(false); }}>
              <b>{fmtDateShort(o.date)}</b><span>{o.second ? 'Second shift from' : 'In since'} {fmtTime(o.start, tz)} · no punch-out</span>
            </button>
          ))}
          <button type="button" className={`fix-day${other ? ' on' : ''}`} onClick={() => { setOther(true); setDate(null); }}>
            <b>{open.length ? 'Another day' : 'Pick a day'}</b><span>Forgot to punch in at all</span>
          </button>
        </div>
      </div>
      {other && (
        <label className="field"><span>Date</span>
          <DateField label="Date" today={today} value={date ?? ''} min={addDays(today, -30)} max={today} onChange={(v) => setDate(v || null)} />
        </label>
      )}
      {done && <p className="claim-hint"><Icon name="check" size={16} />{fmtDateShort(date!)} already has a punch-out. Only missing punches can be fixed.</p>}
      {date && !done && (
        <div className="date-pair">
          {!hit && <label className="field"><span>Started at</span><TimeField label="Started at" value={inT} onChange={setIn} /></label>}
          <label className="field"><span>Finished at</span><TimeField label="Finished at" value={outT} onChange={setOut} /></label>
        </div>
      )}
      <label className="field"><span>What happened</span>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={2} required placeholder="e.g. Left for a client call and forgot to punch out" />
      </label>
      <span className="row-gap wrap form-foot">
        <button className="btn dark" disabled={pending || !date || done || !reason.trim()}>{pending ? <Spinner /> : <Icon name="send" size={16} />}Send for approval</button>
        <span className="muted sm">Your times change only once it’s approved.</span>
      </span>
    </form>
  );
}

/** Approve or decline one request. Declining a correction needs a note. */
export function Decide({ id, what, name, noteRequired }: { id: number; what: 'leave' | 'fix'; name: string; noteRequired?: boolean }) {
  const [pending, run] = useRun();
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const act = (d: 'approve' | 'reject') => run(() => (what === 'leave' ? decideLeave : decideCorrection)(id, d, note));
  const first = name.split(' ')[0];
  return (
    <div className="decide">
      {noting && (
        <label className="field"><span>Note to {first} <small className="muted">{noteRequired ? 'needed to decline' : 'optional'}</small></span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} autoFocus />
        </label>
      )}
      <span className="row-gap wrap">
        <button type="button" className="btn dark sm" disabled={pending} onClick={() => act('approve')}>{pending ? <Spinner /> : <Icon name="check" size={15} />}Approve</button>
        <button type="button" className="btn ghost sm" disabled={pending || (noting && noteRequired && !note.trim())}
          onClick={() => (noting ? act('reject') : setNoting(true))}><Icon name="x" size={15} />{noting ? 'Send decline' : 'Decline'}</button>
        {!noting && <button type="button" className="icon-btn" onClick={() => setNoting(true)} aria-label={`Add a note to ${first}`} title="Add a note"><Icon name="note" size={15} /></button>}
      </span>
    </div>
  );
}

export function CancelRequest({ id, what }: { id: number; what: 'leave' | 'fix' }) {
  const [pending, run] = useRun();
  return (
    <button type="button" className="btn ghost sm" disabled={pending} onClick={() => run(() => (what === 'leave' ? cancelLeave : cancelCorrection)(id))}>
      {pending ? <Spinner /> : <Icon name="x" size={14} />}Cancel
    </button>
  );
}

const DAY_KIND: Record<DayKind, { label: string; hint: string; icon: string }> = {
  holiday: { label: 'Holiday', hint: 'Nobody is marked absent', icon: 'calendar' },
  wfh: { label: 'Work from home', hint: 'Everyone works from home', icon: 'home' },
};
/** The To date a From–To pair means: never before From, at most 31 days. */
const endOf = (from: string, to: string) => (!to || to < from ? from : to > addDays(from, 30) ? addDays(from, 30) : to);

/** The CEO and the super admin: set company days, one or a run like 1st – 5th, as holidays or work-from-home days, also for
 *  days just past; those stay listed under Earlier, so one set by mistake can be removed. */
export function HolidayManager({ holidays, earlier, today }: { holidays: Holiday[]; earlier: Holiday[]; today: string }) {
  const [pending, run] = useRun();
  const [kind, setKind] = useState<DayKind>('holiday');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [name, setName] = useState('');
  const end = from ? endOf(from, to) : to;
  const n = from ? daysBetween(from, end) : 0;
  const wfh = kind === 'wfh';
  const what = wfh ? (n > 1 ? `${n} WFH days` : 'WFH day') : n > 1 ? `${n} holidays` : 'holiday';
  const send = () => run(() => addCompanyDays({ kind, from, to: end, name }), (r) => { if (r.ok) { setFrom(''); setTo(''); setName(''); } });
  return (
    <>
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <fieldset className="div-pick kind-pick">
          <legend>What kind</legend>
          {(['holiday', 'wfh'] as const).map((k) => (
            <label key={k} className={`div-option${kind === k ? ' on' : ''}${k === 'wfh' ? ' wfh' : ''}`}>
              <input type="radio" name="day-kind" checked={kind === k} onChange={() => setKind(k)} />
              <span className="circle xs dark"><Icon name={DAY_KIND[k].icon} size={16} /></span>
              <span><b>{DAY_KIND[k].label}</b><small>{DAY_KIND[k].hint}</small></span>
            </label>
          ))}
        </fieldset>
        <div className="date-pair">
          <label className="field"><span>From</span>
            <DateField label="From" today={today} value={from} min={addDays(today, -BACKDATE)} max={addDays(today, 730)} range={from ? { from, to: end } : undefined}
              onChange={(v) => { setFrom(v); if (!to || v > to) setTo(v); }} />
          </label>
          <label className="field"><span>To <small className="muted">same day for one</small></span>
            <DateField label="To" today={today} value={end} min={from || addDays(today, -BACKDATE)} max={from ? addDays(from, 30) : addDays(today, 730)}
              range={from ? { from, to: end, end: true } : undefined} onChange={setTo} />
          </label>
        </div>
        <label className="field"><span>{wfh ? 'Reason' : 'Holiday'}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder={wfh ? 'e.g. Office move' : n > 1 ? 'e.g. Christmas break' : 'e.g. Christmas'} />
        </label>
        <span className="row-gap wrap form-foot">
          <button className="btn dark" disabled={pending || !from || !name.trim()}>{pending ? <Spinner /> : <Icon name="plus" size={16} />}Add {what}</button>
          <span className="muted sm">{from ? `${fmtSpan(from, end)}${n > 1 ? ` · ${n} days` : ''}` : wfh ? 'People punch in as usual.' : 'Nobody is marked absent.'}</span>
        </span>
      </form>
      <HolidayList holidays={holidays} earlier={earlier} today={today} remove={(days) => run(() => removeCompanyDays(days))} pending={pending} />
    </>
  );
}

type Remove = { remove?: (days: string[]) => void; pending?: boolean };
/** Upcoming company days, a run of days (24 – 26 Dec) as one entry; then the ones just past (`earlier`), latest first. */
export function HolidayList({ holidays, earlier = [], today, max, ...rest }: { holidays: Holiday[]; earlier?: Holiday[]; today: string; max?: number } & Remove) {
  const runs = dayRuns(holidays).slice(0, max), past = dayRuns(earlier).reverse(), year = today.slice(0, 4);
  const list = (rs: typeof runs, over = false) => (
    <ul className={`holiday-list${over ? ' past' : ''}`}>{rs.map((r) => <DayRun key={r.days[0]} run={r} year={year} over={over} {...rest} />)}</ul>
  );
  return (
    <>
      {runs.length ? list(runs) : <p className="empty sm">No holidays or WFH days coming up.</p>}
      {past.length > 0 && <><h3 className="list-label">Earlier<small>last {BACKDATE} days</small></h3>{list(past, true)}</>}
    </>
  );
}

function DayRun({ run, year, over, remove, pending }: { run: ReturnType<typeof dayRuns>[number]; year: string; over: boolean } & Remove) {
  const [sure, setSure] = useState(false);
  const first = run.days[0], last = run.days.at(-1)!, n = run.days.length, wfh = run.kind === 'wfh';
  const weekday = new Date(first + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' });
  return (
    <li>
      <span className={`hol-date${wfh ? ' wfh' : ''}`}><b>{Number(first.slice(8))}</b><span>{monthShort(first)}</span></span>
      <span>
        <b>{run.name}</b>
        <span>{wfh && <em className="hol-kind">Everyone&nbsp;WFH · </em>}{n > 1 ? `${nb(fmtDateShort(first))} – ${nb(fmtDateShort(last))} · ${n} days` : `${weekday}${first.slice(0, 4) !== year ? `, ${first.slice(0, 4)}` : ''}`}</span>
      </span>
      {remove && (sure
        ? <button type="button" className="btn dark sm pop" autoFocus disabled={pending} onBlur={() => setSure(false)} onClick={() => remove(run.days)}>{n > 1 ? `Remove ${n} days?` : 'Remove?'}</button>
        // a run, or a day already past (people's records change), takes a second tap
        : <button type="button" className="icon-btn" disabled={pending} onClick={() => (n > 1 || over ? setSure(true) : remove(run.days))}
          aria-label={`Remove ${run.name}${n > 1 ? `, ${n} days` : ''}`} title="Remove"><Icon name="trash" size={15} /></button>)}
    </li>
  );
}
const monthShort = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' });
/** No line break inside: a narrow row wraps between the dates, never inside "Dec 24" or "2 days". */
const nb = (s: string) => s.replaceAll(' ', ' ');

type Desk = Pick<LeaveDesk, 'people' | 'teams' | 'setWfh'>;
/** The CEO and the super admin: set work from home for chosen people or whole teams; each person gets a message. */
export function WfhForPeople({ people, teams, setWfh, today }: Desk & { today: string }) {
  const [pending, run] = useRun();
  const [chosen, setChosen] = useState<string[]>([]);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [note, setNote] = useState('');
  const byId = new Map(people.map((p) => [p.id, p]));
  // a team is its lead and its employees and interns; anyone else is under "No team"
  const inTeams = teams.map((t) => ({ key: `team-${t.id}`, label: t.name, people: people.filter((p) => p.id === t.leadId || (p.role !== 'lead' && p.teamId === t.id)) }));
  const placed = new Set(inTeams.flatMap((g) => g.people.map((p) => p.id)));
  const groups = [...inTeams, { key: 'team-none', label: 'No team', people: people.filter((p) => !placed.has(p.id)) }].filter((g) => g.people.length);
  const pick = (v: string) => {
    const add = groups.find((g) => g.key === v)?.people.map((p) => p.id) ?? [v];
    setChosen((c) => [...c, ...add.filter((id) => byId.has(id) && !c.includes(id))]);
  };
  const end = endOf(from, to), n = daysBetween(from, end);
  const who = chosen.length === 1 ? firstName(byId.get(chosen[0])!.name) : plural(chosen.length, 'person');
  const send = () => run(() => addWfh({ userIds: chosen, from, to: end, note }), (r) => { if (r.ok) { setChosen([]); setNote(''); } });
  // what is set from today on; then what is over (set after the fact, or ended), latest first, so a mistake can still be removed
  const ahead = setWfh.filter((b) => b.to >= today), past = setWfh.filter((b) => b.to < today).reverse();
  if (!people.length) return <p className="empty sm">Nobody punches in yet. Add people first.</p>;
  return (
    <>
      <form className="stack-form" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <label className="field"><span>Who</span>
          <Select label="Who" value="" placeholder={chosen.length ? 'Add someone else, or a team…' : 'Pick people, or a whole team…'} onChange={pick}
            options={groups.flatMap((g) => {
              const all = g.people.every((p) => chosen.includes(p.id));
              return [
                { value: g.key, label: g.key === 'team-none' ? 'Everyone without a team' : `Everyone in ${g.label}`, hint: plural(g.people.length, 'person'), group: g.label, icon: 'team', disabled: all, on: all },
                ...g.people.map((p) => ({ value: p.id, label: p.name, hint: p.role === 'lead' ? 'lead' : p.role === 'intern' ? 'intern' : undefined, group: g.label,
                  avatar: { name: p.name, src: p.avatar }, disabled: chosen.includes(p.id), on: chosen.includes(p.id) })),
              ];
            })} />
        </label>
        {chosen.length > 0 && (
          <div className="pick-chips" aria-label="Picked">
            {chosen.map((id) => {
              const p = byId.get(id)!;
              return (
                <span key={id} className="pick-chip">
                  <Avatar name={p.name} size={24} src={p.avatar} /><span>{p.name}</span>
                  <button type="button" onClick={() => setChosen((c) => c.filter((x) => x !== id))} aria-label={`Take ${p.name} out`} title="Take out"><Icon name="x" size={13} /></button>
                </span>
              );
            })}
            {chosen.length > 1 && <button type="button" className="pick-clear" onClick={() => setChosen([])}>Clear all</button>}
          </div>
        )}
        <div className="date-pair">
          <label className="field"><span>From</span>
            <DateField label="From" today={today} value={from} min={addDays(today, -BACKDATE)} max={addDays(today, 180)} range={{ from, to: end }} onChange={(v) => { setFrom(v); if (v > to) setTo(v); }} />
          </label>
          <label className="field"><span>To</span>
            <DateField label="To" today={today} value={end} min={from} max={addDays(from, 30)} range={{ from, to: end, end: true }} onChange={setTo} />
          </label>
        </div>
        <label className="field"><span>Note <small className="muted">optional · they see it</small></span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="e.g. The office is being painted this week" />
        </label>
        <span className="row-gap wrap form-foot">
          <button className="btn dark" disabled={pending || !chosen.length || !from}>{pending ? <Spinner /> : <Icon name="home" size={16} />}{chosen.length ? `Set ${who} to WFH` : 'Pick people first'}</button>
          <span className="muted sm">{fmtSpan(from, end)}{n > 1 ? ` · ${n} days` : ''}{chosen.length ? `. ${chosen.length > 1 ? 'Each gets' : 'They get'} a message.` : ''}</span>
        </span>
      </form>
      {ahead.length ? <ul className="wfh-list">{ahead.map((b) => <WfhEntry key={b.key} b={b} over={false} />)}</ul>
        : <p className="empty sm">Nobody is set to work from home.</p>}
      {past.length > 0 && <>
        <h3 className="list-label">Earlier<small>last {BACKDATE} days</small></h3>
        <ul className="wfh-list past">{past.map((b) => <WfhEntry key={b.key} b={b} over />)}</ul>
      </>}
    </>
  );
}

/** One time work from home was set: its days, note and people. Cancel it for one person, or for everyone in it; one that is
 *  `over` is removed instead, as if never set. */
function WfhEntry({ b, over }: { b: LeaveDesk['setWfh'][number]; over: boolean }) {
  const [pending, run] = useRun();
  const [sure, setSure] = useState<number | 'all' | null>(null); // waiting for the second tap
  const cancel = (ids: number[]) => run(() => removeWfh(ids), () => setSure(null));
  const n = daysBetween(b.from, b.to), verb = over ? 'Remove' : 'Cancel';
  return (
    <li className={pending ? 'busy' : undefined}>
      <span className="hol-date wfh"><b>{Number(b.from.slice(8))}</b><span>{monthShort(b.from)}</span></span>
      <span className="wfh-main">
        <b>{fmtSpan(b.from, b.to)}</b>
        <small>{plural(n, 'day')}{b.by ? ` · set by ${b.by}` : ''}</small>
        {b.note && <span className="req-reason">“{b.note}”</span>}
        <span className="pick-chips">
          {b.people.map((p) => (
            <span key={p.id} className="pick-chip">
              <Avatar name={p.name} size={24} src={p.avatar} /><span>{p.name}</span>
              {sure === p.id
                ? <button type="button" className="chip-sure" autoFocus disabled={pending} onBlur={() => setSure(null)} onClick={() => cancel([p.id])}>{verb}?</button>
                : <button type="button" disabled={pending} onClick={() => setSure(p.id)} aria-label={`${verb} work from home for ${p.name}`} title={`${verb} for them`}><Icon name="x" size={13} /></button>}
            </span>
          ))}
        </span>
      </span>
      {b.people.length > 1 && (sure === 'all'
        ? <button type="button" className="btn dark sm pop" autoFocus disabled={pending} onBlur={() => setSure(null)} onClick={() => cancel(b.people.map((p) => p.id))}>{verb} for all {b.people.length}?</button>
        : <button type="button" className="icon-btn" disabled={pending} onClick={() => setSure('all')} aria-label={`${verb} work from home for all ${b.people.length}`} title={`${verb} for everyone`}><Icon name="trash" size={15} /></button>)}
    </li>
  );
}
