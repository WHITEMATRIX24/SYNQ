// Pure helpers shared by server and client components. Every time is formatted in the company timezone
// passed in, so server and browser render identical text.
import type { BlockKind, DayKind, DealStage, Division, Holiday, LeaveKind, Milestone, ModuleStatus, ProjectKind, RequestStatus, Role, SprintStatus, Task, TouchKind, TraineeKpi } from './types';

export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export const fmtTime = (iso: string | null | undefined, tz: string) =>
  iso ? new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }) : '—';
export const fmtDateLong = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateShort = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
/** One day, or a first – last range: "Thu, Dec 24" or "Thu, Dec 24 – Sat, Dec 26". */
export const fmtSpan = (a: string, b: string) => (a === b ? fmtDateShort(a) : `${fmtDateShort(a)} – ${fmtDateShort(b)}`);
/** Calendar days from `from` to `to`, both included. */
export const daysBetween = (from: string, to: string) => (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5 + 1;
export const fmtDateCaps = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();
export const fmtStamp = (iso: string, tz: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const dur = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
export const aboutHours = (ms: number) => {
  const h = ms / 36e5;
  if (h < 1) return `about ${Math.max(1, Math.round(ms / 60000))} min`;
  const r = Math.round(h);
  return `about ${r} hour${r === 1 ? '' : 's'}`;
};
/** Hours worked for a punch; open punches count up to now unless they are stale (forgotten punch-out). */
/** The longest a shift can run, the same limit punch() in the database uses to close one after midnight. */
export const SHIFT_MAX = 16 * 36e5;
/** Still at work: the open shift (a lead's second one if they came back) began under 16 h ago, so it may run past
 *  midnight into the next date. Older and still open, it's a missed punch-out. */
export const isLive = (a: { punch_in: string; punch_out: string | null; in_2?: string | null }, now = Date.now()) =>
  !a.punch_out && now - Date.parse(a.in_2 ?? a.punch_in) < SHIFT_MAX;
export const workedMs = (a: { punch_in: string; punch_out: string | null; in_2?: string | null; out_1?: string | null } | null | undefined, now = Date.now()) => {
  if (!a) return 0;
  const gap = a.in_2 && a.out_1 ? Date.parse(a.in_2) - Date.parse(a.out_1) : 0; // a lead's break between two shifts
  if (a.punch_out) return Date.parse(a.punch_out) - Date.parse(a.punch_in) - gap;
  if (!isLive(a, now)) return 0;
  return now - Date.parse(a.punch_in) - gap;
};

export const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
/** The name a person goes by: the first word that is not an initial, so "K. P. Annamma" is Annamma. */
export const firstName = (name: string) => {
  const words = name.trim().split(/\s+/);
  return words.find((w) => !/^(\p{L}\.)*\p{L}\.?$/u.test(w)) ?? words[0];
};
export const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w === 'person' ? 'people' : `${w}s`}`;
export const roleLabel = (r: Role) => ({ superadmin: 'Super admin', admin: 'Admin', lead: 'Team lead', employee: 'Employee', intern: 'Intern' })[r];
/** Team members: placed in a team, rated by its lead. */
export const isMemberRole = (r: Role) => r === 'employee' || r === 'intern';
/** Everyone who punches in and logs work. */
export const isWorkerRole = (r: Role) => r === 'lead' || r === 'employee' || r === 'intern';
export const DIVISIONS: Division[] = ['tech', 'bd'];
export const divisionName = (d: Division) => ({ tech: 'Tech', bd: 'Business Development' })[d];
export const divisionShort = (d: Division) => ({ tech: 'Tech', bd: 'BD' })[d];
/** "Tech lead", "BD employee", "Tech intern", "Admin (CEO)" … */
export const personLabel = (role: Role, division: Division | null) =>
  division && isWorkerRole(role) ? `${divisionShort(division)} ${role}` : role === 'admin' ? 'Admin (CEO)' : roleLabel(role);
export const isDivision = (v: unknown): v is Division => v === 'tech' || v === 'bd';
/** Exact clock time to the second, for reports. */
export const fmtTimeExact = (iso: string | null | undefined, tz: string) =>
  iso ? new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '—';
export const avgRating = (tasks: Pick<Task, 'rating'>[]) => {
  const r = tasks.filter((t) => t.rating != null);
  return r.length ? r.reduce((s, t) => s + (t.rating as number), 0) / r.length : null;
};
export const greeting = (tz: string) => {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
/** Minutes since midnight of an instant, in the company timezone (for the attendance timeline). */
export const minutesOfDay = (iso: string, tz: string) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(iso));
  return Number(p.find((x) => x.type === 'hour')!.value) * 60 + Number(p.find((x) => x.type === 'minute')!.value);
};
export const attLine = (a: { punch_in: string; punch_out: string | null } | null | undefined, tz: string) =>
  !a ? 'Not punched in' : a.punch_out ? `${fmtTime(a.punch_in, tz)} – ${fmtTime(a.punch_out, tz)} · ${dur(workedMs(a))}` : `In since ${fmtTime(a.punch_in, tz)}`;

/* ---------------- leave, WFH, holidays, punch corrections ---------------- */
export const LEAVE_KINDS: LeaveKind[] = ['casual', 'sick', 'half', 'wfh'];
/** How many days back company days (holidays, WFH days) and WFH for chosen people can start: a sudden closure or a WFH day
 *  is often marked once it has happened. */
export const BACKDATE = 60;
/** Icon names (components/views PATHS) for each kind. */
export const LEAVE_ICON: Record<LeaveKind, string> = { casual: 'sun', sick: 'heart', half: 'half', wfh: 'home' };
export const isLeaveKind = (v: unknown): v is LeaveKind => LEAVE_KINDS.includes(v as LeaveKind);
export const leaveLabel = (k: LeaveKind) => ({ sick: 'Sick leave', casual: 'Casual leave', half: 'Half day', wfh: 'Work from home' })[k];
/** What others see: sick or casual is just "On leave" unless the viewer may approve it. */
export const leaveShort = (k: LeaveKind, hide = false) => ({ sick: hide ? 'On leave' : 'Sick leave', casual: hide ? 'On leave' : 'Casual leave', half: 'Half day', wfh: 'WFH' })[k];
/** Days a leave request covers; a half day counts as half. */
export const leaveDays = (r: { kind: LeaveKind; starts_on: string; ends_on: string }) => (r.kind === 'half' ? 0.5 : daysBetween(r.starts_on, r.ends_on));
type DayOff = { user_id: string; kind: LeaveKind; starts_on: string; ends_on: string };
/** The leave someone has on a day. Leave beats work from home, so a sick day inside a WFH stretch reads as sick; on one of the
 *  company's work-from-home days (`wfh`), a day with nothing else is WFH. */
export const leaveOn = (leave: DayOff[], userId: string, date: string, wfh?: Set<string>): LeaveKind | null => {
  const mine = leave.filter((l) => l.user_id === userId && l.starts_on <= date && l.ends_on >= date);
  return (mine.findLast((l) => l.kind !== 'wfh') ?? mine.at(-1))?.kind ?? (wfh?.has(date) ? 'wfh' : null);
};
/** Work from home the CEO or the super admin set for someone: approved the moment it was made. A request is decided later. */
export const addedByHand = (r: { created_at: string; decided_at: string | null }) => r.decided_at === r.created_at;
/** Company days (sorted) in a row with the same name and kind, read as one: Christmas break, Thu, Dec 24 – Sat, Dec 26. */
export const dayRuns = (days: Holiday[]) => days.reduce<{ days: string[]; name: string; kind: DayKind }[]>((out, h) => {
  const last = out.at(-1);
  if (last && last.name === h.name && last.kind === h.kind && addDays(last.days.at(-1)!, 1) === h.day) last.days.push(h.day);
  else out.push({ days: [h.day], name: h.name, kind: h.kind });
  return out;
}, []);
export const statusLabel = (s: RequestStatus) => ({ pending: 'Waiting for approval', approved: 'Approved', rejected: 'Declined', cancelled: 'Cancelled' })[s];
export const isTime = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
/** "2026-12-08" + "18:30" in the company timezone → the instant, as an ISO string. */
export function zonedIso(date: string, time: string, tz: string) {
  const [y, mo, d] = date.split('-').map(Number), [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (t: number) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(t / 60000) * 60000;
  };
  const first = wall - offset(wall);
  return new Date(wall - offset(first)).toISOString(); // second pass settles a DST edge
}
/** "HH:MM" of an instant in the company timezone, for a time input. */
export const hhmm = (iso: string, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

/* ---------------- incentive sprints ---------------- */
// The company claim form's calendar: Sprint 1 is the 1st–10th, Sprint 2 the 11th–20th, Sprint 3 the 21st to the last day.
/** The sprint a day falls in. Its claim is due the day after it ends: the 11th, the 21st or the 1st. */
export function sprintOf(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  const n = day <= 10 ? 1 : day <= 20 ? 2 : 3;
  const ym = d.slice(0, 8);
  const end = n === 3 ? new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) : ym + (n === 1 ? '10' : '20'); // day 0 of next month = last day
  return { n, start: ym + ['01', '11', '21'][n - 1], end, due: addDays(end, 1) };
}
export const sprintBefore = (start: string) => sprintOf(addDays(start, -1)).start;
export const sprintAfter = (start: string) => sprintOf(sprintOf(start).due).start;
export const sprintName = (start: string) => `Sprint ${sprintOf(start).n}`;
/** The sprint a page's ?s= asks for: any date picks its sprint, and planning reaches at most one sprint ahead. */
export function pickSprint(q: unknown, today: string) {
  const current = sprintOf(today).start, last = sprintAfter(current);
  if (!isDate(q)) return current;
  const s = sprintOf(q).start;
  return s > last ? last : s;
}
const monShort = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' });
/** "Dec 11–20, 2026" */
export const sprintRange = (start: string) => `${monShort(start)} ${Number(start.slice(8))}–${Number(sprintOf(start).end.slice(8))}, ${start.slice(0, 4)}`;
/** "December 2026" */
export const monthYear = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });

export const SPRINT_CAP = 5000; // ₹ per sprint, from the claim form
export const MONTH_CAP = 15000; // ₹ per month: three sprints at the cap, so the per-sprint cap already enforces it
export const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
export const PROJECT_KINDS: ProjectKind[] = ['client', 'internal', 'tool'];
export const kindLabel = (k: ProjectKind) => ({ client: 'Client project', internal: 'Internal project', tool: 'Internal tool' })[k];
export const MILESTONES: Milestone[] = ['takeover', 'mvp', 'uat', 'uat_fix', 'production', 'other'];
export const milestoneLabel = (m: Milestone) => ({
  takeover: 'Project takeover / proposal acceptance', mvp: 'MVP delivery', uat: 'UAT deployment',
  uat_fix: 'UAT feedback and bug fixing', production: 'Production deployment', other: 'Other distinct approved milestone',
})[m];
export const TRAINEE_KPIS: TraineeKpi[] = ['yes', 'exception', 'no'];
export const traineeLabel = (t: TraineeKpi) => ({ yes: 'Yes, a trainee joined', exception: 'No, exception requested', no: 'No trainee' })[t];

/* ---------------- business development ---------------- */
export const DEAL_STAGES: DealStage[] = ['lead', 'contacted', 'meeting', 'proposal', 'negotiation', 'won', 'lost'];
export const OPEN_STAGES: DealStage[] = ['lead', 'contacted', 'meeting', 'proposal', 'negotiation'];
export const isDealStage = (s: unknown): s is DealStage => DEAL_STAGES.includes(s as DealStage);
export const isOpenStage = (s: DealStage) => s !== 'won' && s !== 'lost';
export const dealStageLabel = (s: DealStage) =>
  ({ lead: 'Lead', contacted: 'Contacted', meeting: 'Meeting', proposal: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' })[s];
export const TOUCH_KINDS: TouchKind[] = ['call', 'email', 'meeting', 'note'];
export const isTouchKind = (k: unknown): k is TouchKind => TOUCH_KINDS.includes(k as TouchKind);
export const touchLabel = (k: TouchKind) => ({ call: 'Call', email: 'Email', meeting: 'Meeting', note: 'Note' })[k];
/** ₹12.5L, ₹3.2Cr, ₹85K: pipeline totals at a glance. */
export const inrShort = (n: number) =>
  n >= 1e7 ? `₹${+(n / 1e7).toFixed(1)}Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(1)}L` : n >= 1e3 ? `₹${+(n / 1e3).toFixed(1)}K` : `₹${n}`;
/** Business Development staff: the people the pipeline is for. */
export const isBd = (p: { role: Role; division: Division | null }) => p.division === 'bd' && (p.role === 'lead' || p.role === 'employee' || p.role === 'intern');

/* ---------------- project modules ---------------- */
export const MODULE_STATUSES: ModuleStatus[] = ['planned', 'building', 'testing', 'done', 'on_hold'];
export const isModuleStatus = (s: unknown): s is ModuleStatus => MODULE_STATUSES.includes(s as ModuleStatus);
export const moduleLabel = (s: ModuleStatus) => ({ planned: 'Planned', building: 'In progress', testing: 'Testing', done: 'Done', on_hold: 'On hold' })[s];
/** A project's progress across its modules: the average of each module's progress, rounded. */
export const modulesPercent = (mods: { progress: number }[]) => (mods.length ? Math.round(mods.reduce((n, m) => n + m.progress, 0) / mods.length) : 0);

/* ---------------- client portal ---------------- */
/** The stages a client follows, in order. Takeover appears only for a project taken over from someone else. */
export type Stage = 'takeover' | 'mvp' | 'uat' | 'uat_fix' | 'production';
export const stageLabel = (s: Stage) => ({ takeover: 'Takeover', mvp: 'MVP', uat: 'UAT', uat_fix: 'UAT fixes', production: 'Live' })[s];
/** A delivered target's tag for clients: its stage, or "Milestone" for anything else. */
export const deliverableLabel = (m: Milestone) => (m === 'other' ? 'Milestone' : stageLabel(m));
export type StageStep = { stage: Stage; on: string | null; state: 'done' | 'now' | 'later' };

/** Where a project stands, from its leads' sprint targets. A stage is reached the day its first target was done (a target
 *  missed in one sprint is set again in the next, so one done is enough); reaching a later stage passes the ones before it,
 *  dated only if they were tracked. Progress counts reached stages, so a project is at 100% once it is live. */
export function projectStages(targets: { milestone: Milestone; done_on: string | null }[]) {
  const order: Stage[] = targets.some((t) => t.milestone === 'takeover') ? ['takeover', 'mvp', 'uat', 'uat_fix', 'production'] : ['mvp', 'uat', 'uat_fix', 'production'];
  const dates = order.map((s) => targets.reduce<string | null>((first, t) => (t.milestone === s && t.done_on && (!first || t.done_on < first) ? t.done_on : first), null));
  const reached = dates.reduce((n, d, i) => (d ? i + 1 : n), 0);
  return {
    steps: order.map((stage, i): StageStep => ({ stage, on: dates[i], state: i < reached ? 'done' : i === reached ? 'now' : 'later' })),
    percent: Math.round((reached / order.length) * 100),
    current: reached < order.length ? order[reached] : null, // null: live
  };
}
export type ProjectStages = ReturnType<typeof projectStages>;

/** What a claim's chip says, from its status and the calendar. */
export function claimState(status: SprintStatus | null | undefined, start: string, today: string) {
  const s = sprintOf(start);
  if (status === 'approved') return { label: 'Approved', tone: 'accent' } as const;
  if (status === 'submitted') return { label: 'Submitted', tone: 'solid' } as const;
  if (status === 'returned') return { label: 'Returned for changes', tone: 'plain' } as const;
  if (today < start) return { label: 'Upcoming', tone: 'plain' } as const;
  if (today <= s.end) return { label: 'In progress', tone: 'plain' } as const;
  return { label: today === s.due ? 'Claim due today' : 'Not submitted', tone: 'plain' } as const;
}

// Self-check: the sprint calendar at month ends, leap years and the year boundary.
if (process.env.NODE_ENV !== 'production') {
  const c = (d: string, start: string, end: string, due: string) => {
    const s = sprintOf(d);
    console.assert(s.start === start && s.end === end && s.due === due, `sprintOf(${d}) gave ${JSON.stringify(s)}`);
  };
  c('2026-12-01', '2026-12-01', '2026-12-10', '2026-12-11');
  c('2026-12-10', '2026-12-01', '2026-12-10', '2026-12-11');
  c('2026-12-11', '2026-12-11', '2026-12-20', '2026-12-21');
  c('2026-12-31', '2026-12-21', '2026-12-31', '2027-01-01');
  c('2027-02-21', '2027-02-21', '2027-02-28', '2027-03-01');
  c('2028-02-29', '2028-02-21', '2028-02-29', '2028-03-01');
  c('2027-04-30', '2027-04-21', '2027-04-30', '2027-05-01');
  console.assert(sprintBefore('2027-01-01') === '2026-12-21' && sprintAfter('2026-12-21') === '2027-01-01' && sprintAfter('2026-12-01') === '2026-12-11', 'sprint neighbours');
  console.assert(pickSprint(undefined, '2026-12-06') === '2026-12-01' && pickSprint('2026-11-25', '2026-12-06') === '2026-11-21'
    && pickSprint('2027-05-05', '2026-12-06') === '2026-12-11' && pickSprint('2027-01-05', '2026-12-25') === '2027-01-01'
    && pickSprint(['2026-11-01'], '2026-12-06') === '2026-12-01', 'pickSprint');
  console.assert(firstName('K. P. Annamma') === 'Annamma' && firstName('A.R. Rahman') === 'Rahman' && firstName('Annamma Varghese K P') === 'Annamma'
    && firstName('K P') === 'K' && firstName(' Joel  Thomas ') === 'Joel' && firstName('Al Pacino') === 'Al', 'firstName');
  console.assert(zonedIso('2026-12-08', '18:30', 'Asia/Kolkata') === '2026-12-08T13:00:00.000Z' && zonedIso('2026-12-08', '00:15', 'Asia/Kolkata') === '2026-12-07T18:45:00.000Z'
    && zonedIso('2026-07-01', '09:00', 'America/New_York') === '2026-07-01T13:00:00.000Z' && hhmm('2026-12-08T13:00:00Z', 'Asia/Kolkata') === '18:30', 'zonedIso');
  console.assert(leaveDays({ kind: 'casual', starts_on: '2026-12-30', ends_on: '2027-01-02' }) === 4 && leaveDays({ kind: 'half', starts_on: '2026-12-08', ends_on: '2026-12-08' }) === 0.5
    && isTime('09:05') && !isTime('24:00') && !isTime('9:05'), 'leave helpers');
  const off: DayOff[] = [{ user_id: 'a', kind: 'wfh', starts_on: '2026-12-14', ends_on: '2026-12-18' }, { user_id: 'a', kind: 'sick', starts_on: '2026-12-16', ends_on: '2026-12-16' }];
  const wfhDay = new Set(['2026-12-16', '2026-12-25']);
  console.assert(leaveOn(off, 'a', '2026-12-16') === 'sick' && leaveOn(off, 'a', '2026-12-15') === 'wfh' && leaveOn(off, 'a', '2026-12-19') === null
    && leaveOn(off, 'b', '2026-12-25', wfhDay) === 'wfh' && leaveOn(off, 'a', '2026-12-16', wfhDay) === 'sick' && leaveOn(off, 'b', '2026-12-24', wfhDay) === null
    && daysBetween('2026-12-30', '2027-01-02') === 4 && daysBetween('2026-12-09', '2026-12-09') === 1
    && fmtSpan('2026-12-24', '2026-12-24') === 'Thu, Dec 24' && addedByHand({ created_at: 'x', decided_at: 'x' }) && !addedByHand({ created_at: 'x', decided_at: null }), 'leaveOn, spans');
  const runs = dayRuns([{ day: '2026-12-24', name: 'Break', kind: 'holiday' }, { day: '2026-12-25', name: 'Break', kind: 'holiday' }, { day: '2026-12-26', name: 'Break', kind: 'wfh' },
    { day: '2026-12-28', name: 'Break', kind: 'wfh' }, { day: '2026-12-31', name: 'Eve', kind: 'holiday' }, { day: '2027-01-01', name: 'New Year', kind: 'holiday' }]);
  console.assert(runs.map((r) => `${r.days.join('+')}:${r.kind}`).join(' ') === '2026-12-24+2026-12-25:holiday 2026-12-26:wfh 2026-12-28:wfh 2026-12-31:holiday 2027-01-01:holiday', 'dayRuns');
  const st = (ts: [Milestone, string | null][]) => projectStages(ts.map(([milestone, done_on]) => ({ milestone, done_on })));
  const s0 = st([]), s1 = st([['mvp', '2026-12-05'], ['mvp', null], ['uat', null]]), s2 = st([['uat', '2026-12-08']]);
  const s3 = st([['takeover', '2026-11-02'], ['production', '2026-12-01'], ['production', '2026-11-30']]), s4 = st([['other', '2026-12-01']]);
  console.assert(s0.percent === 0 && s0.current === 'mvp' && s0.steps.length === 4 && s0.steps[0].state === 'now' && s0.steps[1].state === 'later', 'stages: nothing yet');
  console.assert(s1.percent === 25 && s1.current === 'uat' && s1.steps[0].on === '2026-12-05' && s1.steps[1].state === 'now', 'stages: one done target reaches MVP');
  console.assert(s2.percent === 50 && s2.steps[0].state === 'done' && s2.steps[0].on === null && s2.current === 'uat_fix', 'stages: a later stage passes the earlier ones');
  console.assert(s3.percent === 100 && s3.current === null && s3.steps.length === 5 && s3.steps[4].on === '2026-11-30' && s3.steps[2].state === 'done', 'stages: live, earliest date');
  console.assert(s4.percent === 0 && s4.current === 'mvp' && deliverableLabel('other') === 'Milestone' && deliverableLabel('uat_fix') === 'UAT fixes', 'stages: other milestones move no stage');
}

/* ---------------- the tech leads' day planner ---------------- */
/** A team lead outside Business Development: the one who plans their day across projects. */
export const isTechLead = (p: { role: Role; division: Division | null }) => p.role === 'lead' && p.division !== 'bd';
export const BLOCK_KINDS: BlockKind[] = ['focus', 'meeting', 'review', 'admin', 'break'];
export const isBlockKind = (v: unknown): v is BlockKind => BLOCK_KINDS.includes(v as BlockKind);
export const blockLabel = (k: BlockKind) => ({ focus: 'Deep work', meeting: 'Meeting', review: 'Review', admin: 'Admin', break: 'Break' })[k];
/** 570 → "9:30 AM"; 1440 → "12:00 AM" (midnight, the end of the day). */
export const minText = (m: number) => {
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
/** 95 → "1 h 35 m"; 60 → "1 h"; 25 → "25 m". */
export const minDur = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ''}` : `${m} m`);
export const minHhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const toMin = (v: string) => { const [h, m] = v.split(':').map(Number); return h * 60 + m; };
