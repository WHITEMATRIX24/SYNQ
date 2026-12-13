// Presentational pieces with no client state: safe in server and client components alike.
import Link from 'next/link';
import { Fragment, ViewTransition, type ReactNode } from 'react';
import { NavLink, Swipe } from './nav-link';
import { aboutHours, addDays, divisionShort, firstName, fmtDateCaps, fmtDateLong, fmtDateShort, fmtTime, initials, kindLabel, leaveShort, minutesOfDay, personLabel, SHIFT_MAX } from '@/lib/format';
import type { Attendance, Division, LeaveKind, ProjectKind, Role } from '@/lib/types';

const PATHS: Record<string, ReactNode> = {
  menu: <><path d="M4 7h16" /><path d="M4 12h16" /><path d="M4 17h10" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2" /></>,
  team: <><circle cx="12" cy="7" r="3" /><circle cx="5" cy="15" r="2.5" /><circle cx="19" cy="15" r="2.5" /><path d="M12 10v3M7 14l3-1.5M17 14l-3-1.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="3.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  home: <path d="M4 11 12 4.5l8 6.5v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1Z" />,
  heart: <path d="M12 19.5s-7.5-4.4-7.5-9.7A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6c0 5.3-7.5 9.7-7.5 9.7Z" />,
  half: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" fill="currentColor" /></>,
  fix: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /><path d="M16.5 19.5 21 15" /></>,
  history: <><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" /><path d="M3 4v4h4" /><path d="M12 8v4l3 2" /></>,
  activity: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  download: <><path d="M12 4v11M7 10l5 5 5-5" /><path d="M5 20h14" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />,
  logout: <><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M15 8l2 2" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
  'eye-off': <><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16.6 16.6 0 0 1-2.6 3.4M6.6 6.6C3.9 8.3 2.5 12 2.5 12S6 18.5 12 18.5a9 9 0 0 0 5.4-1.8M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  left: <path d="m15 5-7 7 7 7" />,
  right: <path d="m9 5 7 7-7 7" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  note: <><path d="M5 4h14v11l-5 5H5z" /><path d="M14 20v-5h5" /></>,
  power: <><path d="M12 3v8" /><path d="M6.3 6.8a8 8 0 1 0 11.4 0" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13 7 4 4" /></>,
  star: <path d="m12 3 2.8 5.8 6.2.9-4.5 4.4 1 6.2L12 17.4l-5.5 2.9 1-6.2L3 9.7l6.2-.9z" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6" /></>,
  arrow: <path d="M7 17 17 7M9 7h8v8" />,
  code: <path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />,
  briefcase: <><rect x="3" y="7" width="18" height="13" rx="3" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18" /></>,
  print: <><path d="M7 9V3h10v6" /><rect x="3" y="9" width="18" height="8" rx="2" /><path d="M7 14h10v7H7z" /></>,
  up: <path d="M7 11v9H4v-9zM7 11l4-8a2.5 2.5 0 0 1 2.5 2.5V9h5.2a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.5 20H7" />,
  down: <path d="M7 13V4H4v9zM7 13l4 8a2.5 2.5 0 0 0 2.5-2.5V15h5.2a2 2 0 0 0 2-2.3l-1.2-7A2 2 0 0 0 17.5 4H7" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  camera: <><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>,
  bell: <><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2.2 2.2 0 0 0 4 0" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  send: <><path d="M21 3 10 14" /><path d="m21 3-7 18-4-7-7-4z" /></>,
  report: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h7M9 17h5" /></>,
  target: <><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.6" /></>,
  rupee: <path d="M7 4.5h10M7 9h10M9 4.5c3.8 0 5.6 1.8 5.6 4.5S12.8 13.5 9 13.5H7.5l7.5 6" />,
};
export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

// Greys only: the palette is strictly black and white.
// White Matrix tints: midnight, brand-bright indigo, deep teal, slate indigo, graphite. All keep white initials above 4.5:1.
const SHADES = ['#1b1c3d', '#4a4fc4', '#145f60', '#3a3d6b', '#2f2f32'];
const shade = (s: string) => SHADES[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % SHADES.length];
export function Avatar({ name, size = 36, ring = false, src }: { name: string; size?: number; ring?: boolean; src?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- tiny pre-resized avatars from our own bucket; next/image adds nothing here
  if (src) return <img className={`avatar photo${ring ? ' ring' : ''}`} src={src} alt="" width={size} height={size} loading="lazy" decoding="async" style={{ width: size, height: size }} title={name} />;
  return (
    <span className={`avatar${ring ? ' ring' : ''}`} style={{ width: size, height: size, background: shade(name), fontSize: size * 0.36 }} title={name} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
export function AvatarStack({ names, max = 4, size = 30 }: { names: string[]; max?: number; size?: number }) {
  const extra = names.length - max;
  return (
    <span className="stack" aria-label={names.join(', ')}>
      {names.slice(0, max).map((n, i) => <Avatar key={i} name={n} size={size} ring />)}
      {extra > 0 && <span className="avatar ring more" style={{ width: size, height: size, fontSize: size * 0.34 }}>+{extra}</span>}
    </span>
  );
}

export function Stars({ value, size = 14 }: { value: number | null; size?: number }) {
  const v = value ?? 0;
  return (
    <span className="stars-ro" aria-label={value == null ? 'Not rated' : `${value.toFixed(1)} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={n <= Math.round(v) ? 'on' : ''}><Icon name="star" size={size} /></span>
      ))}
    </span>
  );
}
export const rating = (v: number | null) => (v == null ? '–' : v.toFixed(1));

/** Thin line chart; null points are skipped. */
export function Sparkline({ values, max = 5, w = 220, h = 56, fill = true }: { values: (number | null)[]; max?: number; w?: number; h?: number; fill?: boolean }) {
  const n = values.length;
  const pts = values.map((v, i) => (v == null ? null : [n === 1 ? w / 2 : (i / (n - 1)) * w, h - 4 - (Math.min(v, max) / max) * (h - 8)] as const));
  const segs = [pts.filter((p): p is readonly [number, number] => p != null)]; // days without ratings are skipped, not drawn as gaps
  if (segs[0].length < 2) return null; // one rated day is no trend: a lone end dot reads as a glitch
  const line = (s: (readonly [number, number])[]) => s.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const last = [...pts].reverse().find(Boolean);
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label="Trend">
      {fill && segs.map((s, i) => s.length > 1 && <path key={'f' + i} className="spark-fill" d={`${line(s)}L${s.at(-1)![0]},${h}L${s[0][0]},${h}Z`} />)}
      {segs.map((s, i) => <path key={i} className="spark-line" d={line(s)} pathLength={1} vectorEffect="non-scaling-stroke" />)}
      {last && <circle className="spark-dot" cx={last[0]} cy={last[1]} r="3.5" />}
    </svg>
  );
}

/** Vertical bars with labels underneath. */
export function Bars({ data, labels, highlight }: { data: number[]; labels: string[]; highlight?: number }) {
  const max = Math.max(1, ...data);
  return (
    <div className="bars" role="img" aria-label={labels.map((l, i) => `${l}: ${data[i]}`).join(', ')}>
      {data.map((v, i) => (
        <div key={i} className={`bar${i === highlight ? ' hi' : ''}`} style={{ '--i': i } as React.CSSProperties}>
          <span className="bar-val">{v}</span>
          <span className="bar-col"><span style={{ height: `${Math.max(4, (v / max) * 100)}%` }} /></span>
          <span className="bar-lab">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Big thin title with the date navigator underneath, like the reference "Management" header.
 *  Phones get a week strip instead of the arrows: pass date + basePath (day pages) or week (the Today page). */
export function PageHead({ title, date, today, basePath, right, sub, keep, back, week, future, dots }: {
  title: string; date?: string; today?: string; basePath?: string; right?: ReactNode; sub?: ReactNode; keep?: Record<string, string | null>;
  back?: { href: string; label: string }; week?: { dots: string[]; links: Record<string, string> };
  future?: boolean; dots?: string[]; // future: days after today open too (a planner); dots: days to mark on the week strip
}) {
  const href = (d: string | null) => withQuery(basePath!, { ...keep, date: d === today ? null : d });
  let strip: ReactNode = null;
  if (date && basePath && today) {
    const max = future ? '9999-12-31' : today;
    const lastWeek = addDays(monday(date), 7) > max, thisWeek = monday(date) === monday(today);
    const next = shiftMonth(date, 1), nextDay = addDays(date, 7);
    const nextWeek = lastWeek ? null : href(nextDay < max ? nextDay : max);
    strip = (
      <WeekStrip date={date} today={today} max={max} label="Choose day" to={href} dots={dots} swipe={{ prev: href(addDays(date, -7)), next: nextWeek }}
        prev={<NavLink href={href(shiftMonth(date, -1))} aria-label={fmtDateLong(shiftMonth(date, -1))} prefetch={false} scroll={false}>{monthName(shiftMonth(date, -1))}</NavLink>}
        next={next.slice(0, 7) <= max.slice(0, 7) ? <NavLink href={href(next < max ? next : max)} aria-label={fmtDateLong(next < max ? next : max)} prefetch={false} scroll={false}>{monthName(next)}</NavLink> : null}
        nav={
          <span className="wk-nav">
            {!thisWeek && <NavLink className="chip" href={href(null)} prefetch={false} scroll={false}>Today</NavLink>}
            <NavLink className="circle sm" href={href(addDays(date, -7))} aria-label="Previous week" prefetch={false} scroll={false}><Icon name="left" size={16} /></NavLink>
            {!nextWeek ? <span className="circle sm off" aria-hidden="true"><Icon name="right" size={16} /></span>
              : <NavLink className="circle sm" href={nextWeek} aria-label="Next week" prefetch={false} scroll={false}><Icon name="right" size={16} /></NavLink>}
          </span>
        } />
    );
  } else if (week && today) {
    strip = <WeekStrip date={today} today={today} label="This week" to={(d) => week.links[d] ?? null} dots={week.dots}
      prev={<NavLink href="/history" aria-label="History">{monthName(shiftMonth(today, -1))}</NavLink>} />;
  }
  return (
    <div className="head">
      {back && <NavLink className="back-link" href={back.href}><span className="circle xs"><Icon name="left" size={14} /></span>{back.label}</NavLink>}
      <h1>{title}</h1>
      <div className="head-row">
        {date && basePath ? (
          <nav className="datenav" aria-label="Choose day">
            <span className="datenav-label">{fmtDateCaps(date)}</span>
            <NavLink className="circle sm" href={href(addDays(date, -1))} aria-label="Previous day" scroll={false}><Icon name="left" size={16} /></NavLink>
            {future || date < today! ? <NavLink className="circle sm" href={href(addDays(date, 1))} aria-label="Next day" scroll={false}><Icon name="right" size={16} /></NavLink>
              : <span className="circle sm off" aria-hidden="true"><Icon name="right" size={16} /></span>}
            {date !== today && <NavLink className="chip" href={href(null)} scroll={false}>Today</NavLink>}
          </nav>
        ) : <span className="datenav-label">{sub}</span>}
        {right}
      </div>
      {strip}
    </div>
  );
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monday = (d: string) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
const monthName = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });
/** The same day n months away, clamped to that month's length (31 March - 1 month = 28 February). */
const shiftMonth = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, new Date(Date.UTC(y, m + n, 0)).getUTCDate()))).toISOString().slice(0, 10);
};

/** Phone-only (CSS hides it on wider screens): the month with its neighbours faded, then the week with the
 *  chosen day as a tall ink capsule. Past days link, future days are faded and inert. */
function WeekStrip({ date, today, max = today, label, to, dots = [], prev, next, nav, swipe }: {
  date: string; today: string; max?: string; label: string; to: (d: string) => string | null; dots?: string[]; prev: ReactNode; next?: ReactNode; nav?: ReactNode;
  swipe?: { prev: string | null; next: string | null }; // a sideways swipe on the days opens the week before or after
}) {
  const start = monday(date);
  return (
    <nav className="wk" aria-label={label}>
      <div className="wk-top">
        <div className="wk-months">
          <span className="wk-side wk-prev">{prev}</span>
          <b className="wk-cur">{monthName(date)}{date.slice(0, 4) !== today.slice(0, 4) && <span className="wk-year">{date.slice(0, 4)}</span>}</b>
          <span className="wk-side">{next ?? <span aria-hidden="true">{monthName(shiftMonth(date, 1))}</span>}</span>
        </div>
        {nav}
      </div>
      <Swipe prev={swipe?.prev} next={swipe?.next} at={date}>
      <ol className="wk-days">
        {WEEKDAYS.map((wd, i) => {
          const d = addDays(start, i);
          const body = <>
            {d === date && <ViewTransition name="wk-pill" share="pill-morph" default="none"><span className="wk-pill" aria-hidden="true" /></ViewTransition>}
            <span className="wk-dow">{d === today ? 'Today' : wd}</span><span className="wk-num">{Number(d.slice(8))}</span>
            {dots.includes(d) && <span className="wk-dot" aria-hidden="true" />}
          </>;
          const link = d !== date && d <= max ? to(d) : null;
          return (
            <li key={d}>
              {d === date ? <span className="wk-day on" aria-current="date">{body}</span>
                : link ? <NavLink className="wk-day" href={link} prefetch={false} scroll={link.includes('#')} aria-label={`${fmtDateLong(d)}${dots.includes(d) ? ', present' : ''}`}>{body}</NavLink>
                : <span className={`wk-day${d > max ? ' off' : ''}`}>{body}</span>}
            </li>
          );
        })}
      </ol>
      </Swipe>
    </nav>
  );
}

/** basePath + only the params that have a value. */
export const withQuery = (path: string, params: Record<string, string | null | undefined>) => {
  const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return q ? `${path}?${q}` : path;
};

/** Link-based segmented control; the black pill slides to the chosen option on navigation. One per page. */
export function Segmented({ items, active, label = 'Filter' }: { items: { label: string; href: string }[]; active: string; label?: string }) {
  return (
    <nav className="seg" aria-label={label}>
      {items.map((i) => (
        <NavLink key={i.label} href={i.href} scroll={false} className={i.label === active ? 'on' : ''} aria-current={i.label === active ? 'page' : undefined}>
          {i.label === active && <ViewTransition name="seg-pill" share="pill-morph" default="none"><span className="seg-pill" aria-hidden="true" /></ViewTransition>}
          <span className="seg-text">{i.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export type TimelineRow = { id: string; name: string; attendance: Attendance | null; href?: string; avatar?: string | null; leave?: LeaveKind | null };
/** Gantt of the day: each pill runs from punch-in to punch-out (or now) and never past it. One too short for its name shows
 *  the photo, and grows leftwards on hover to show the rest. A team lead who punched in again gets a second pill at its real
 *  time, after a dashed break. */
export function Timeline({ rows, tz, isToday, holiday, wfhDay }: { rows: TimelineRow[]; tz: string; isToday: boolean; holiday?: string | null; wfhDay?: string | null }) {
  // eslint-disable-next-line react-hooks/purity -- server component, rendered once per request
  const now = Date.now();
  const present = rows.filter((r) => r.attendance);
  const firsts = present.map((r) => firstName(r.name).toLowerCase());
  /** One shift on the axis, in minutes of the day. A missing out is "now" (even on yesterday's axis, for a shift that
   *  runs past midnight), or stale (forgotten) once it started 16 h ago. */
  const shift = (inIso: string, outIso: string | null) => {
    const start = minutesOfDay(inIso, tz);
    const stale = !outIso && now - Date.parse(inIso) >= SHIFT_MAX;
    const endIso = outIso ?? (stale ? null : new Date(now).toISOString());
    let end = endIso ? minutesOfDay(endIso, tz) : start + 30;
    if (end < start) end = 24 * 60; // crosses midnight
    const ms = stale ? 0 : (endIso ? Date.parse(endIso) : now) - Date.parse(inIso);
    return { start, end: Math.min(end, 24 * 60), open: !outIso && !stale, stale, ms, inIso, outIso };
  };
  const short = (ms: number) => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`; };
  const span = present.map((r, i) => {
    const a = r.attendance!;
    const shifts = a.in_2 && a.out_1 ? [shift(a.punch_in, a.out_1), shift(a.in_2, a.punch_out)] : [shift(a.punch_in, a.punch_out)];
    const shared = firsts.indexOf(firsts[i]) !== firsts.lastIndexOf(firsts[i]); // two Haris in that day: both show in full
    return { r, who: shared ? r.name : firstName(r.name), shifts, start: shifts[0].start, end: shifts.at(-1)!.end };
  });
  const from = Math.min(9 * 60, ...span.map((s) => Math.floor(s.start / 60) * 60));
  const to = Math.max(19 * 60, ...span.map((s) => Math.ceil(s.end / 60) * 60));
  const hours = Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from / 60 + i);
  // hour labels: every hour (every other on a very long day); a narrow card keeps about six and hides the .minor rest
  const every = hours.length > 16 ? 2 : 1;
  const step = Math.ceil((hours.length - 1) / 6 / every) * every;
  const minor = (h: number) => (h - hours[0]) % step !== 0;
  const pos = (m: number) => ((m - from) / (to - from)) * 100;
  const label = (h: number) => `${((h + 11) % 12) + 1}${h < 12 || h === 24 ? 'am' : 'pm'}`;
  const nowM = isToday ? minutesOfDay(new Date(now).toISOString(), tz) : null;

  if (!rows.length) return <p className="empty">No one to show yet.</p>;
  // nobody punched in: on a holiday or a day everyone is away, say so instead of drawing an empty axis
  const missing = rows.filter((r) => !r.attendance);
  const groups = [
    { key: 'off', label: 'On leave', rows: missing.filter((r) => r.leave && r.leave !== 'wfh') },
    { key: 'wfh', label: 'Working from home', rows: missing.filter((r) => r.leave === 'wfh') },
    { key: 'none', label: holiday ? 'Not in' : 'Not punched in', rows: missing.filter((r) => !r.leave) },
  ].filter((g) => g.rows.length);
  return (
    <div className="timeline">
      <div className="tl-scroll">
        <div className="tl-inner">
          <div className="tl-hours" aria-hidden="true">
            {hours.filter((h) => (h - hours[0]) % every === 0).map((h) => <span key={h} className={minor(h) ? 'minor' : undefined} style={{ left: `${pos(h * 60)}%` }}>{label(h)}</span>)}
          </div>
          <div className="tl-rows">
            {hours.map((h) => <i key={h} className={minor(h) ? 'tl-grid minor' : 'tl-grid'} style={{ left: `${pos(h * 60)}%` }} aria-hidden="true" />)}
            {nowM != null && nowM >= from && nowM <= to && <i className="tl-now" style={{ left: `${pos(nowM)}%` }} aria-hidden="true" />}
            {span.map(({ r, who, shifts, end }, idx) => (
              <div key={r.id} className={shifts.length > 1 ? 'tl-row two' : 'tl-row'}>
                {/* the gap up to punch-in: gives way when a short pill needs room for its photo (see .tl-lead) */}
                <i className="tl-lead" style={{ flexBasis: `${pos(shifts[0].start)}%` }} />
                {shifts.map((s, k) => {
                  const second = k > 0;
                  const dur = s.stale ? 'no punch-out' : shifts.length > 1 ? short(s.ms) : aboutHours(s.ms); // two shifts: exact and compact
                  const title = `${r.name}${r.leave ? ` (${leaveShort(r.leave, true)})` : ''}${shifts.length > 1 ? `, shift ${k + 1}` : ''}: ${fmtTime(s.inIso, tz)} – ${s.outIso ? fmtTime(s.outIso, tz) : s.stale ? 'no punch-out' : 'now'}`;
                  // exactly as long as the shift: the right end is the real end (the now line for anyone still in)
                  const style = { '--i': idx, '--w': `${pos(s.end) - pos(s.start)}%` } as React.CSSProperties;
                  const cls = `tl-pill${shifts.length > 1 && !second ? ' first' : ''}${second ? ' second' : ''}${s.open ? ' live' : ''}${s.stale ? ' stale' : ''}`;
                  const body = second
                    ? <span className="tl-text"><span className="tl-dur">{dur}</span></span>
                    : <><Avatar name={r.name} size={26} ring src={r.avatar} /><span className="tl-text"><span className="tl-name">{who}</span>{' '}<span className="tl-dur">{dur}</span></span></>;
                  const prev = shifts[k - 1];
                  const pill = r.href
                    ? <Link href={r.href} className={cls} style={style} title={title} aria-label={title}>{body}</Link>
                    : <span className={cls} style={style} title={title} aria-label={title}>{body}</span>;
                  if (!second) return <Fragment key={k}>{pill}</Fragment>;
                  const gapMs = Date.parse(s.inIso) - Date.parse(prev.outIso!);
                  const gapTitle = `Break: ${fmtTime(prev.outIso!, tz)} – ${fmtTime(s.inIso, tz)}`;
                  return (
                    <Fragment key={k}>
                      {/* the break fills the space between the pills */}
                      <span className="tl-break" style={{ '--i': idx } as React.CSSProperties} title={gapTitle} aria-label={gapTitle}>
                        <span className="tl-break-label">Break · {short(gapMs)}</span>
                      </span>
                      {pill}
                    </Fragment>
                  );
                })}
                {/* after the last pill: holds its right end on the real end time */}
                <i className="tl-tail" style={{ flexBasis: `${100 - pos(end)}%` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
      {holiday && <p className="tl-holiday"><Icon name="calendar" size={16} />Holiday · {holiday}. Nobody is marked absent {isToday ? 'today' : 'that day'}.</p>}
      {wfhDay && <p className="tl-holiday wfh"><Icon name="home" size={16} />Work from home · {wfhDay}. Everyone works from home {isToday ? 'today' : 'that day'} and punches in as usual.</p>}
      {groups.map((g) => (
        <p key={g.key} className="tl-absent">
          <span>{g.label}</span>
          {g.rows.map((r) => (
            <span key={r.id} className={`tl-absent-name${r.leave ? ` kind-${r.leave === 'wfh' || r.leave === 'half' ? r.leave : 'leave'}` : ''}`}>
              <Avatar name={r.name} size={22} src={r.avatar} />{r.name}
              {r.leave === 'half' && <span className="tl-off">Half day</span>}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

export const dayLabel = (d: string, today: string) => (d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : fmtDateShort(d));

/** The scene the glass floats over: porcelain forms lit from the top left, drifting slowly. */
export function Backdrop() {
  return <div className="backdrop" aria-hidden="true"><i className="form f1" /><i className="form f2" /><i className="form f3" /><i className="form f4" /></div>;
}

/** Tech = solid, BD = outlined, so the two divisions read apart at a glance in black and white. */
export function DivisionBadge({ d, long = false }: { d: Division | null; long?: boolean }) {
  if (!d) return null;
  return (
    <span className={`div-badge ${d}`} title={d === 'tech' ? 'Tech division' : 'Business Development division'}>
      <Icon name={d === 'tech' ? 'code' : 'briefcase'} size={12} />{long ? (d === 'tech' ? 'Tech' : 'Business Development') : divisionShort(d)}
    </span>
  );
}

/** Client projects in brand indigo, WhiteMatrix internal projects outlined in it, internal tools with a teal dot. */
export function KindBadge({ kind }: { kind: ProjectKind }) {
  return <span className={`kind ${kind}`}>{kindLabel(kind)}</span>;
}

/* ---------------- dashboard helpers ---------------- */
/** The person's position, shown on every dashboard so nobody wonders what they can do. */
export function RoleChip({ role, division }: { role: Role; division: Division | null }) {
  const icon = role === 'superadmin' ? 'key' : role === 'admin' ? 'briefcase' : role === 'lead' ? 'team' : role === 'intern' ? 'star' : 'user';
  return <span className={`role-chip ${role}`}><Icon name={icon} size={14} />{personLabel(role, division)}</span>;
}

/** Today's steps, ticked off from real data. */
export function DayChecklist({ items }: { items: { label: string; done: boolean; hint?: string }[] }) {
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? done / items.length : 0;
  return (
    <section className="card checklist">
      <div className="card-head">
        <h2>Today&apos;s checklist</h2>
        <span className="ring" aria-label={`${done} of ${items.length} done`}>
          <svg viewBox="0 0 36 36" width="40" height="40" aria-hidden="true">
            <circle cx="18" cy="18" r="15" className="ring-bg" />
            <circle cx="18" cy="18" r="15" className="ring-fg" pathLength={1} style={{ strokeDashoffset: 1 - pct }} />
          </svg>
          <b>{done}/{items.length}</b>
        </span>
      </div>
      <ol className="steps">
        {items.map((i, n) => (
          <li key={i.label} className={i.done ? 'done' : ''} style={{ '--i': n } as React.CSSProperties}>
            <span className="tick" aria-hidden="true">{i.done ? <Icon name="check" size={14} /> : n + 1}</span>
            <span><b>{i.label}</b>{i.hint && <span className="muted">{i.hint}</span>}</span>
          </li>
        ))}
      </ol>
      {done === items.length && <p className="all-done">All done for today. Nice work!</p>}
    </section>
  );
}

const GUIDE: Record<Role, string[]> = {
  employee: [
    'Tap Punch in when you start. The time is stamped by the server and can’t be edited.',
    'Log each task as you finish it — type it and press Enter.',
    'Your team lead rates every task from 1 to 5 stars and may leave a note.',
    'The CEO may like 👍 or dislike 👎 your work, and can send you to-dos — they pop up and stay under “From the CEO” until you mark them done.',
    'Tap Punch out when you leave. My history shows every past day, your hours and ratings.',
  ],
  intern: [
    'Tap Punch in when you start. The time is stamped by the server and can’t be edited.',
    'Log what you built or learned as you finish it — type it and press Enter.',
    'Your team lead rates every task from 1 to 5 stars and may leave a note to help you grow.',
    'The CEO may like 👍 or dislike 👎 your work, and can send you to-dos — they pop up and stay under “From the CEO” until you mark them done.',
    'Tap Punch out when you leave. My history shows every past day, your hours and ratings.',
  ],
  lead: [
    'Punch in and out like everyone else — the timeline shows who is in right now. The CEO rates your own tasks.',
    '“To rate” collects every unrated task from the last two weeks in one list: give stars and notes without changing days.',
    '“This week” shows each member’s attendance, hours, tasks and rating at a glance. Tap a name for their full history.',
    'Send a to-do or note to the whole team, or to one person from their page. It pops up on their dashboard.',
    'Add tasks for members on their cards, log your own work at the bottom, and download your team’s CSV from the header.',
    'Incentive sprint: pick the projects you work on, set targets for each 10-day sprint (1st–10th, 11th–20th, 21st–month end) and tick them off with a date and evidence. Submit the claim from the sprint’s last day; the CEO approves up to ₹5,000.',
  ],
  admin: [
    'Overview shows who is in, hours, tasks and ratings for any day — filter by Tech or BD.',
    'Open anyone to see their history; like 👍 or dislike 👎 any task right there or in the Daily report.',
    'Rate your team leads: “Leads to rate” on Overview lists their unrated tasks — give 1 to 5 stars and a note. Leads rate everyone else.',
    'On a person’s page, send a To-do (“Daniel, complete this”) or a Note — it pops up on their dashboard and you see when it is seen and done.',
    'Daily report has exact punch times, every task, star and comment, with CSV export and print.',
    'Incentive sprints shows every lead’s targets and KPIs for each 10-day sprint. Approve a claim (up to ₹5,000 a sprint) or return it with a note.',
  ],
  superadmin: [
    'People: add employees, interns, leads and the CEO; set their division, team, password and picture.',
    'Teams: create Tech and BD teams and choose each team’s lead.',
    'You can rate, comment on, react to or remove any task, and message anyone.',
    'Incentive sprints: see and review every lead’s claims like the CEO, and keep the project list tidy.',
    'Activity log records every important change, and who made it.',
  ],
};

/** Collapsible “how this works” for the viewer’s role. */
export function RoleGuide({ role, division }: { role: Role; division: Division | null }) {
  return (
    <details className="card guide span-all">
      <summary>
        <span className="circle xs dark"><Icon name="note" size={14} /></span>
        <b>How Synq works for you</b>
        <RoleChip role={role} division={division} />
        <span className="guide-caret" aria-hidden="true"><Icon name="right" size={16} /></span>
      </summary>
      <ol className="guide-steps">{GUIDE[role].map((g) => <li key={g}>{g}</li>)}</ol>
    </details>
  );
}
