// The Leave page (asking for leave, WFH and punch fixes, approving them) and the Calendar page (the month, company holidays).
import type { LeaveDesk } from '@/lib/data';
import {
  BACKDATE, LEAVE_ICON as KIND_ICON, addDays, addedByHand, dayRuns, dur, fmtDateLong, fmtDateShort, fmtSpan, fmtStamp, fmtTime, firstName, isWorkerRole, leaveDays, leaveLabel, leaveOn, leaveShort,
  isLive, monthYear, plural, statusLabel, workedMs,
} from '@/lib/format';
import type { LeaveKind, Profile, RequestStatus } from '@/lib/types';
import { DayDetails, type DayInfo } from './day-details';
import { CancelRequest, Decide, FixForm, HolidayList, HolidayManager, LeaveForm, WfhForPeople, type OpenDay } from './leave-ui';
import { NavLink, Swipe } from './nav-link';
import { Avatar, Icon, PageHead, withQuery } from './views';

const span = fmtSpan;
const dayCount = (r: { kind: LeaveKind; starts_on: string; ends_on: string }) => { const n = leaveDays(r); return n === 0.5 ? 'half a day' : plural(n, 'day'); };
const STATUS_CHIP: Record<RequestStatus, string> = { pending: 'chip live', approved: 'chip accent', rejected: 'chip', cancelled: 'chip off' };
const USED_LABEL: Record<LeaveKind, string> = { casual: 'casual', sick: 'sick', half: 'half days', wfh: 'WFH' };

export function LeaveView({ desk, me, today, tz, fix, approver }: { desk: LeaveDesk; me: Profile; today: string; tz: string; fix: string | null; approver: string }) {
  const worker = isWorkerRole(me.role);
  const boss = me.role === 'admin' || me.role === 'superadmin';
  const waiting = desk.leaveQueue.length + desk.fixQueue.length;

  // days with a shift still open (a forgotten punch-out), except today's live one and days already asked about
  const asked = new Set(desk.myFixes.filter((c) => c.status === 'pending').map((c) => c.date));
  // eslint-disable-next-line react-hooks/purity -- server component, rendered once per request
  const now = Date.now();
  const open: OpenDay[] = desk.recent
    .filter((a) => !a.punch_out && !asked.has(a.date) && !isLive(a, now))
    .map((a) => ({ date: a.date, start: a.in_2 ?? a.punch_in, second: !!a.in_2 })).reverse();
  const closed = desk.recent.filter((a) => a.punch_out).map((a) => a.date);
  const upcoming = desk.holidays.filter((h) => h.day >= today);
  const nextHoliday = upcoming.find((h) => h.kind === 'holiday'), wfhToday = upcoming[0]?.day === today && upcoming[0].kind === 'wfh';

  const used = (k: LeaveKind) => desk.used.filter((r) => r.kind === k).reduce((s, r) => s + leaveDays(r), 0);
  const requests = [
    ...desk.myLeave.map((r) => ({ key: `l${r.id}`, at: r.created_at, what: 'leave' as const, r, fix: null })),
    ...desk.myFixes.map((r) => ({ key: `f${r.id}`, at: r.created_at, what: 'fix' as const, r: null, fix: r })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);

  const approvals = (boss || desk.team) && (
    <section className="card span-all approvals" id="approvals">
      <div className="card-head">
        <h2>Waiting for you {waiting > 0 && <sup>{waiting}</sup>}</h2>
        <span className="muted">{boss ? 'Leave and punch fixes from anyone' : `From ${desk.team!.name}`}</span>
      </div>
      {waiting ? (
        <ul className="req-list">
          {desk.leaveQueue.map((r) => (
            <li key={`l${r.id}`} className={`req kind-${r.kind}`}>
              <Avatar name={r.name} size={40} src={r.avatar} />
              <span className="req-main">
                <b>{r.name}</b>
                <span className="req-what"><span className="kind-tag"><Icon name={KIND_ICON[r.kind]} size={13} />{leaveLabel(r.kind)}</span>{span(r.starts_on, r.ends_on)} · {dayCount(r)}</span>
                {r.reason && <span className="req-reason">“{r.reason}”</span>}
                <span className="req-meta">Asked {fmtStamp(r.created_at, tz)}</span>
              </span>
              <Decide id={r.id} what="leave" name={r.name} />
            </li>
          ))}
          {desk.fixQueue.map((c) => (
            <li key={`f${c.id}`} className="req kind-fix">
              <Avatar name={c.name} size={40} src={c.avatar} />
              <span className="req-main">
                <b>{c.name}</b>
                <span className="req-what"><span className="kind-tag"><Icon name="fix" size={13} />Punch fix</span>{fmtDateShort(c.date)}</span>
                <span className="req-diff">
                  <span><small>Recorded</small>{c.day
                    ? `${fmtTime(c.day.punch_in, tz)} – ${c.day.punch_out ? fmtTime(c.day.punch_out, tz) : c.day.in_2 ? `break, ${fmtTime(c.day.in_2, tz)} – no punch-out` : 'no punch-out'}`
                    : 'No punch that day'}</span>
                  <Icon name="arrow" size={14} />
                  <span className="to"><small>Asked</small>{c.want_in ? `${fmtTime(c.want_in, tz)} – ${fmtTime(c.want_out, tz)}` : `Out at ${fmtTime(c.want_out, tz)}`}
                    {' · '}{dur(c.want_in ? Date.parse(c.want_out) - Date.parse(c.want_in) : c.day ? workedMs({ ...c.day, punch_out: c.want_out }) : 0)}</span>
                </span>
                <span className="req-reason">“{c.reason}”</span>
                <span className="req-meta">Asked {fmtStamp(c.created_at, tz)}</span>
              </span>
              <Decide id={c.id} what="fix" name={c.name} noteRequired />
            </li>
          ))}
        </ul>
      ) : <p className="all-clear"><Icon name="check" size={16} />Nothing waiting. Requests from {boss ? 'everyone' : 'your team'} land here.</p>}
    </section>
  );

  return (
    <>
      <PageHead title="Leave & time off" sub={boss ? 'Approvals, holidays and who’s away' : 'Leave, work from home and punch fixes'}
        right={<span className="head-chips">
          {waiting > 0 && <a className="chip accent" href="#approvals">{plural(waiting, 'request')} waiting</a>}
          {wfhToday && <span className="chip"><Icon name="home" size={14} />&nbsp;Everyone WFH today</span>}
          {nextHoliday && <NavLink className="chip" href="/calendar"><Icon name="calendar" size={14} />&nbsp;{nextHoliday.day === today ? 'Holiday today' : `Next holiday ${fmtDateShort(nextHoliday.day)}`}</NavLink>}
        </span>} />

      {waiting > 0 && approvals}

      {worker && (
        <div className="grid-msg leave-forms">
          <section className="card" id="apply">
            <div className="card-head"><h2>Ask for time off</h2><span className="muted">Leave or WFH</span></div>
            <LeaveForm today={today} approver={approver} />
          </section>
          <section className="card" id="fix">
            <div className="card-head"><h2>Fix a punch</h2><span className="muted">{open.length ? plural(open.length, 'missed punch-out') : 'Missed punch-out or day'}</span></div>
            <FixForm key={fix ?? ''} today={today} tz={tz} open={open} closed={closed} initial={fix} />
          </section>
        </div>
      )}

      <div className="grid-msg">
        {worker && (
          <section className="card">
            <div className="card-head"><h2>My requests</h2><span className="muted">This year</span></div>
            <div className="leave-used">
              {(['casual', 'sick', 'half', 'wfh'] as const).map((k) => (
                <span key={k} className={`kind-${k}`}><Icon name={KIND_ICON[k]} size={15} /><b>{used(k)}</b><small>{USED_LABEL[k]}</small></span>
              ))}
            </div>
            {requests.length ? (
              <ul className="my-reqs">
                {requests.map(({ key, what, r, fix: c }) => {
                  const x = (r ?? c)!;
                  const byHand = !!r && addedByHand(r); // work from home the CEO or the super admin set: theirs to change
                  const canCancel = !byHand && (x.status === 'pending' || (!!r && r.status === 'approved' && r.starts_on > today));
                  return (
                    <li key={key} className={x.status}>
                      <span className="circle xs dark"><Icon name={r ? KIND_ICON[r.kind] : 'fix'} size={14} /></span>
                      <span className="req-main">
                        <b>{r ? `${leaveLabel(r.kind)} · ${span(r.starts_on, r.ends_on)}` : `Punch fix · ${fmtDateShort(c!.date)}`}</b>
                        <span>{r ? dayCount(r) : c!.want_in ? `${fmtTime(c!.want_in, tz)} – ${fmtTime(c!.want_out, tz)}` : `Out at ${fmtTime(c!.want_out, tz)}`}
                          {x.decided_by_name && x.status !== 'pending' && x.status !== 'cancelled' ? ` · ${byHand ? 'set for you' : x.status === 'approved' ? 'approved' : 'declined'} by ${firstName(x.decided_by_name)}` : ''}</span>
                        {x.decision_note && <span className="req-reason">“{x.decision_note}”</span>}
                      </span>
                      <span className={STATUS_CHIP[x.status]}>{x.status === 'pending' ? 'Waiting' : statusLabel(x.status)}</span>
                      {canCancel && <CancelRequest id={x.id} what={what} />}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="empty sm">Nothing asked yet this year.</p>}
          </section>
        )}
        {!waiting && !worker && approvals}
        {boss && (
          <section className="card" id="wfh">
            <div className="card-head"><h2>Work from home</h2><span className="muted">For chosen people</span></div>
            <WfhForPeople people={desk.people} teams={desk.teams} setWfh={desk.setWfh} today={today} />
          </section>
        )}
      </div>
      {!waiting && worker && approvals}
    </>
  );
}

/** The Calendar page: the month, and the company's holidays and WFH days (the CEO and the super admin set them here). */
export function CalendarView({ desk, me, today, month }: { desk: LeaveDesk; me: Profile; today: string; month: string }) {
  const boss = me.role === 'admin' || me.role === 'superadmin';
  const upcoming = desk.holidays.filter((h) => h.day >= today);
  const nextHoliday = upcoming.find((h) => h.kind === 'holiday');
  return (
    <>
      <PageHead title="Calendar" sub="Holidays, leave and work from home, day by day"
        right={<span className="head-chips">
          {nextHoliday && <span className="chip"><Icon name="calendar" size={14} />&nbsp;{nextHoliday.day === today ? 'Holiday today' : `Next holiday ${fmtDateShort(nextHoliday.day)}`}</span>}
          <NavLink className="chip" href="/leave">Leave &amp; requests</NavLink>
        </span>} />
      <section className="card span-all">
        <Calendar desk={desk} month={month} today={today} me={me} />
      </section>
      <section className="card span-all" id="days">
        <div className="card-head"><h2>Holidays &amp; WFH days</h2><span className="muted">Company-wide</span></div>
        {boss ? <HolidayManager holidays={upcoming} earlier={desk.holidays.filter((h) => h.day < today && h.day >= addDays(today, -BACKDATE))} today={today} />
          : <HolidayList holidays={upcoming} today={today} max={8} />}
      </section>
    </>
  );
}

/** The month at a glance: holidays, and who is on leave or working from home each day. Tap a day for its details. */
function Calendar({ desk, month, today, me }: { desk: LeaveDesk; month: string; today: string; me: Profile }) {
  const first = month + '-01';
  const thisMonth = month === today.slice(0, 7);
  const prev = addDays(first, -1).slice(0, 7), next = addDays(first, 32).slice(0, 7);
  const last = addDays(next + '-01', -1);
  const back = (new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7; // weeks start on Monday
  const cells = Array.from({ length: Math.ceil((back + Number(last.slice(8))) / 7) * 7 }, (_, i) => addDays(first, i - back));
  const boss = me.role === 'admin' || me.role === 'superadmin';
  // sick or casual stays between the person and whoever approves it; everybody else sees "On leave"
  const hide = (e: { user_id: string; teamId: number | null; role: Profile['role'] }) =>
    !boss && e.user_id !== me.id && !(desk.team && e.teamId === desk.team.id && e.role !== 'lead');
  const away = desk.month;
  const count = (wfh: boolean) => new Set(away.filter((e) => (e.kind === 'wfh') === wfh).map((e) => e.user_id)).size;
  // the month's company days, a run of days as one line, for the phone list (its cells are too small for names)
  const runs = dayRuns(desk.holidays.filter((h) => h.day.slice(0, 7) === month));
  const kindOf = (k: LeaveKind) => (k === 'sick' || k === 'casual' ? 'leave' : k);
  const info: Record<string, DayInfo> = {}; // what the popup shows for each day: filled while the cells are drawn
  return (
    <>
      <div className="card-head cal-head">
        <h2><Icon name="calendar" size={18} /> {monthYear(first)}</h2>
        <span className="cal-nav">
          <span className="muted">{count(false)} on leave · {count(true)} WFH</span>
          {!thisMonth && <NavLink className="chip" href="/calendar" scroll={false}>This month</NavLink>}
          <NavLink className="circle sm" href={withQuery('/calendar', { m: prev })} aria-label={`Previous month, ${monthYear(prev + '-01')}`} scroll={false}><Icon name="left" size={16} /></NavLink>
          <NavLink className="circle sm" href={withQuery('/calendar', { m: next })} aria-label={`Next month, ${monthYear(next + '-01')}`} scroll={false}><Icon name="right" size={16} /></NavLink>
        </span>
      </div>
      <DayDetails days={info}>
      <Swipe prev={withQuery('/calendar', { m: prev })} next={withQuery('/calendar', { m: next })} at={month}>
      <div className="cal">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d} className="cal-dow" aria-hidden="true">{d}</span>)}
        {cells.map((d, i) => {
          const day = desk.holidays.find((h) => h.day === d), wfh = day?.kind === 'wfh';
          // one line per person: leave inside a stretch of work from home shows as the leave (leaveOn)
          const here = away.filter((e) => e.starts_on <= d && e.ends_on >= d && leaveOn(away, e.user_id, d) === e.kind);
          const cls = ['cal-day', d.slice(0, 7) !== month && 'out', d === today && 'today', i % 7 > 4 && 'weekend', day && (wfh ? 'wfh-day' : 'holiday'), d < today && 'past'].filter(Boolean).join(' ');
          const label = [fmtDateShort(d), day && (wfh ? `Everyone works from home: ${day.name}` : day.name), ...here.map((e) => `${e.name}: ${leaveShort(e.kind, hide(e))}`)].filter(Boolean).join(' · ');
          info[d] = {
            title: fmtDateLong(d), note: d === today ? 'Today' : i % 7 > 4 ? 'Weekend' : null,
            day: day ? { name: day.name, wfh } : null,
            people: here.map((e) => ({ key: e.user_id + e.starts_on, name: e.name, avatar: e.avatar, kind: kindOf(e.kind), what: leaveShort(e.kind, hide(e)), span: e.starts_on === e.ends_on ? null : span(e.starts_on, e.ends_on) })),
          };
          return (
            <button type="button" key={d} className={cls} data-day={d} aria-label={`${label}. Show details`} aria-haspopup="dialog">
              <span className="cal-num" aria-hidden="true">{Number(d.slice(8))}</span>
              {day && <span className="cal-hol" aria-hidden="true">{wfh ? `WFH · ${day.name}` : day.name}</span>}
              {here.length > 0 && (
                <span className="cal-people" aria-hidden="true">
                  {here.slice(0, 3).map((e) => (
                    <span key={e.user_id + e.starts_on} className={`cal-who kind-${kindOf(e.kind)}`}>
                      <i /><span>{firstName(e.name)}</span>
                    </span>
                  ))}
                  {here.length > 3 && <span className="cal-more">+{here.length - 3}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
      </Swipe>
      </DayDetails>
      {(away.length > 0 || runs.length > 0) && (
        <ul className="cal-list">
          {runs.map((r) => (
            <li key={r.days[0]} className={`day kind-${r.kind === 'wfh' ? 'wfh' : 'hol'}`}>
              <i aria-hidden="true" /><b>{r.name}</b><span>{r.kind === 'wfh' ? 'Everyone works from home' : 'Holiday'} · {span(r.days[0], r.days.at(-1)!)}</span>
            </li>
          ))}
          {away.map((e) => (
            <li key={e.user_id + e.starts_on} className={`kind-${e.kind === 'sick' || e.kind === 'casual' ? 'leave' : e.kind}`}>
              <i aria-hidden="true" /><b>{e.name}</b><span>{leaveShort(e.kind, hide(e))} · {span(e.starts_on, e.ends_on)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="cal-legend" aria-hidden="true">
        <span className="kind-leave"><i />Leave</span><span className="kind-half"><i />Half day</span><span className="kind-wfh"><i />Work from home</span><span className="kind-hol"><i />Holiday</span>
        {runs.some((r) => r.kind === 'wfh') && <span className="kind-wfh cal-bar"><i />Everyone WFH</span>}
      </div>
    </>
  );
}

export function LeaveSetup() {
  return (
    <>
      <PageHead title="Leave & time off" sub="Not set up yet" />
      <section className="card empty-card span-all">
        <h2>Leave is almost ready</h2>
        <p className="muted">The database needs one more step: run <code>supabase/migrations/20261211000000_leave_corrections.sql</code> once in the Supabase SQL editor, then reload this page.</p>
      </section>
    </>
  );
}
