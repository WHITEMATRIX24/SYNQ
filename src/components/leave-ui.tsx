'use client';
// The Leave page's forms: ask for leave or WFH, ask to fix a missed punch, approve or decline, cancel, and the holiday list.
import { useState } from 'react';
import { addHoliday, cancelCorrection, cancelLeave, decideCorrection, decideLeave, removeHoliday, requestCorrection, requestLeave } from '@/app/actions';
import { LEAVE_ICON as KIND_ICON, LEAVE_KINDS, addDays, fmtDateShort, fmtTime, leaveDays, leaveLabel } from '@/lib/format';
import type { Holiday, LeaveKind } from '@/lib/types';
import { Spinner } from './client';
import { useRun } from './sprint-ui';
import { Icon } from './views';

const KIND_HINT: Record<LeaveKind, string> = { casual: 'Planned time off', sick: 'Unwell, or a doctor’s visit', half: 'Off for half the day', wfh: 'Working, from home' };
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** Ask for leave or work from home. */
export function LeaveForm({ today, approver }: { today: string; approver: string }) {
  const [pending, run] = useRun();
  const [kind, setKind] = useState<LeaveKind | null>(null);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [reason, setReason] = useState('');
  const end = kind === 'half' ? from : to < from ? from : to;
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
          <input type="date" value={from} min={addDays(today, -30)} max={addDays(today, 180)} required
            onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} />
        </label>
        {kind !== 'half' && (
          <label className="field"><span>To</span>
            <input type="date" value={end} min={from} max={addDays(from, 30)} required onChange={(e) => setTo(e.target.value)} />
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
          <input type="date" value={date ?? ''} min={addDays(today, -30)} max={today} required onChange={(e) => setDate(e.target.value || null)} />
        </label>
      )}
      {done && <p className="claim-hint"><Icon name="check" size={16} />{fmtDateShort(date!)} already has a punch-out. Only missing punches can be fixed.</p>}
      {date && !done && (
        <div className="date-pair">
          {!hit && <label className="field"><span>Started at</span><input type="time" value={inT} onChange={(e) => setIn(e.target.value)} required /></label>}
          <label className="field"><span>Finished at</span><input type="time" value={outT} onChange={(e) => setOut(e.target.value)} required /></label>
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

/** The CEO and the super admin: add and remove company holidays. */
export function HolidayManager({ holidays, today }: { holidays: Holiday[]; today: string }) {
  const [pending, run] = useRun();
  const [day, setDay] = useState('');
  const [name, setName] = useState('');
  return (
    <>
      <form className="holiday-add" onSubmit={(e) => { e.preventDefault(); run(() => addHoliday(day, name), (r) => { if (r.ok) { setDay(''); setName(''); } }); }}>
        <label className="field"><span>Date</span><input type="date" value={day} min={today} onChange={(e) => setDay(e.target.value)} required /></label>
        <label className="field grow"><span>Holiday</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Christmas" required /></label>
        <button className="btn dark" disabled={pending || !day || !name.trim()}>{pending ? <Spinner /> : <Icon name="plus" size={16} />}Add</button>
      </form>
      <HolidayList holidays={holidays} remove={(d) => run(() => removeHoliday(d))} pending={pending} />
    </>
  );
}

export function HolidayList({ holidays, remove, pending }: { holidays: Holiday[]; remove?: (day: string) => void; pending?: boolean }) {
  if (!holidays.length) return <p className="empty sm">No holidays coming up.</p>;
  return (
    <ul className="holiday-list">
      {holidays.map((h) => (
        <li key={h.day}>
          <span className="hol-date"><b>{Number(h.day.slice(8))}</b><span>{new Date(h.day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' })}</span></span>
          <span><b>{h.name}</b><span>{new Date(h.day + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', year: 'numeric' })}</span></span>
          {remove && <button type="button" className="icon-btn" disabled={pending} onClick={() => remove(h.day)} aria-label={`Remove ${h.name}`} title="Remove"><Icon name="trash" size={15} /></button>}
        </li>
      ))}
    </ul>
  );
}
