import 'server-only';
import { cache } from 'react';
import { adminClient } from './supabase';
import { assignedProjectModules, isPhase, type WorkOwner } from './project-assignment';
import { canRecordTeamWork } from './project-permissions';
import { summarizeTeamProgress } from './team-progress';
import { BACKDATE, addDays, isLive, leaveShort, addedByHand, leaveOn, projectStages, sprintAfter, sprintBefore, sprintOf, workedMs } from './format';
import type { Attendance, ClientAccount, Correction, DayKind, Deal, Division, Holiday, LeaveRequest, Message, Milestone, PlanBlock, Profile, Project, ProjectKind, ProjectModule, ProjectRequest, Sprint, SprintTarget, Task, Team, TouchKind } from './types';

const db = () => adminClient();
type DbError = { message: string; code?: string };
type Res<T> = PromiseLike<{ data: T[] | null; error: DbError | null }>;

/** A table that doesn't exist yet: its migration hasn't been run. Sprint loaders turn this into null. */
class NotSetUp extends Error {}
const dbError = (e: DbError) => (e.code === 'PGRST205' || e.code === '42P01' ? new NotSetUp(e.message) : new Error(e.message));

/** Supabase caps a response at 1000 rows; page through so reports never silently truncate. */
async function all<T>(build: (from: number, to: number) => Res<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw dbError(error);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}
async function one<T>(q: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T | null> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data;
}

const TASK_COLS = 'id, user_id, date, title, created_by, rating, feedback, rated_at, ceo_reaction, creator:profiles!tasks_created_by_fkey(name), rater:profiles!tasks_rated_by_fkey(name), reactor:profiles!tasks_ceo_reacted_by_fkey(name)';
type TaskRow = Omit<Task, 'created_by_name' | 'rated_by_name' | 'ceo_reacted_by_name'> & { creator: { name: string } | null; rater: { name: string } | null; reactor: { name: string } | null };
const toTask = ({ creator, rater, reactor, ...t }: TaskRow): Task =>
  ({ ...t, created_by_name: creator?.name ?? null, rated_by_name: rater?.name ?? null, ceo_reacted_by_name: reactor?.name ?? null });

// cache(): a page and the loaders it calls often ask for the same person or team; within one render they share one database call.
export const profileById = cache((id: string) =>
  one<Profile>(db().from('profiles').select('id, username, name, role, division, team_id, active, avatar_url').eq('id', id).maybeSingle()));
export const leadTeam = cache((leadId: string) => one<Team>(db().from('teams').select('id, name, division, lead_id').eq('lead_id', leadId).maybeSingle()));
export const teamById = cache((id: number) => one<Team>(db().from('teams').select('id, name, division, lead_id').eq('id', id).maybeSingle()));

/** Tasks in [from, to] for these people, or for everybody (null). */
export async function tasksFor(userIds: string[] | null, from: string, to: string): Promise<Task[]> {
  if (userIds && !userIds.length) return [];
  const rows = await all<TaskRow>((a, b) => {
    let q = db().from('tasks').select(TASK_COLS).gte('date', from).lte('date', to);
    if (userIds) q = q.in('user_id', userIds);
    return q.order('id').range(a, b) as unknown as Res<TaskRow>;
  });
  return rows.map(toTask);
}
export async function attendanceFor(userIds: string[] | null, from: string, to: string): Promise<Attendance[]> {
  if (userIds && !userIds.length) return [];
  type Row = Omit<Attendance, 'in_2' | 'out_1'> & { punch_in_2: string | null; punch_out_2: string | null };
  const rows = await all<Row>((a, b) => {
    let q = db().from('attendance').select('id, user_id, date, punch_in, punch_out, punch_in_2, punch_out_2, corrected_at').gte('date', from).lte('date', to);
    if (userIds) q = q.in('user_id', userIds);
    return q.order('punch_in').range(a, b) as unknown as Res<Row>;
  });
  // One day = first in to last out, so every screen reads a lead's two shifts as one day (workedMs drops the break).
  return rows.map(({ punch_in_2, punch_out_2, ...r }) => ({
    ...r, punch_out: punch_in_2 ? punch_out_2 : r.punch_out, in_2: punch_in_2, out_1: r.punch_out,
  }));
}

/** Attendance row that is "current" for punching: today's, or an overnight one still open. */
// cached per request: the top bar's punch button and the page ask for the same row
export const currentAttendance = cache(async (userId: string, today: string): Promise<Attendance | null> => {
  const rows = await attendanceFor([userId], addDays(today, -1), today);
  return rows.find((r) => r.date === today)
    ?? rows.find((r) => isLive(r)) // yesterday's shift still running past midnight (a lead's second one counts from its own start)
    ?? null;
});
/** The latest day in the week before today whose punch was never closed, leaving out the one still open now (`currentId`). */
export const lastMissed = (rows: Pick<Attendance, 'id' | 'date' | 'punch_out'>[], today: string, currentId?: number) =>
  rows.filter((r) => r.date >= addDays(today, -7) && r.date < today && !r.punch_out && r.id !== currentId).sort((a, b) => a.date.localeCompare(b.date)).at(-1)?.date ?? null;
export async function missedPunchOut(userId: string, today: string, currentId?: number) {
  return lastMissed(await attendanceFor([userId], addDays(today, -7), addDays(today, -1)), today, currentId);
}

/** Daily average rating for the last `days` days (oldest first). Null where nothing was rated. */
export function dailyAverages(tasks: Pick<Task, 'date' | 'rating'>[], today: string, days: number) {
  const sums = new Map<string, [number, number]>();
  for (const t of tasks) if (t.rating != null) {
    const s = sums.get(t.date) ?? [0, 0];
    sums.set(t.date, [s[0] + t.rating, s[1] + 1]);
  }
  return Array.from({ length: days }, (_, i) => {
    const d = addDays(today, i - days + 1);
    const s = sums.get(d);
    return { date: d, value: s ? s[0] / s[1] : null };
  });
}

export type Person = Pick<Profile, 'id' | 'name' | 'username' | 'role' | 'division' | 'team_id' | 'avatar_url'>;
const activePeople = () =>
  all<Person>((a, b) => db().from('profiles').select('id, name, username, role, division, team_id, avatar_url')
    .eq('active', true).in('role', ['lead', 'employee', 'intern']).order('name').range(a, b) as unknown as Res<Person>);
const allTeams = () => all<Team>((a, b) => db().from('teams').select('id, name, division, lead_id').order('name').range(a, b) as unknown as Res<Team>);

/** The CEO's rating queue: active team leads' unrated tasks from the last two weeks, newest day first. One round trip: the
 *  owner is joined in (!inner) and filtered there, instead of loading the leads first. */
export async function leadsToRate(today: string) {
  type Row = TaskRow & { owner: { name: string } };
  const rows = await all<Row>((a, b) => db().from('tasks').select(`${TASK_COLS}, owner:profiles!tasks_user_id_fkey!inner(name, role, active)`)
    .eq('owner.role', 'lead').eq('owner.active', true).is('rating', null).gte('date', addDays(today, -13)).lte('date', today)
    .order('id').range(a, b) as unknown as Res<Row>);
  return rows.map(({ owner, ...t }) => ({ task: toTask(t), who: owner.name }))
    .sort((a, b) => b.task.date.localeCompare(a.task.date) || a.task.id - b.task.id);
}

export const teamMembers = cache(async (teamId: number) =>
  all<Person>((a, b) => db().from('profiles').select('id, name, username, role, division, team_id, avatar_url')
    .eq('team_id', teamId).in('role', ['employee', 'intern']).eq('active', true).order('name').range(a, b) as unknown as Res<Person>));

type Rated = Pick<Task, 'user_id' | 'date' | 'rating'>;
/** Everything the CEO / super admin dashboard shows for one day, optionally for one division only. */
export async function companyOverview(date: string, division: Division | null = null) {
  const from30 = addDays(date, -29);
  // one round trip: the month's tasks load with the people (only what the numbers need), and are narrowed to them below
  const [everybody, everyTeam, attAll, att14All, taskRows, [company], leaveDay] = await Promise.all([
    activePeople(),
    allTeams(),
    attendanceFor(null, date, date),
    attendanceFor(null, addDays(date, -13), date),
    all<Rated>((a, b) => db().from('tasks').select('user_id, date, rating').gte('date', from30).lte('date', date).order('id').range(a, b) as unknown as Res<Rated>),
    holidaysIn(date, date),
    approvedLeave(null, date, date),
  ]);
  const active = new Set(everybody.map((p) => p.id));
  const tasksAll = taskRows.filter((t) => active.has(t.user_id));
  // a company day is a holiday (nobody is absent) or a WFH day (everyone without leave of their own works from home)
  const holiday = company?.kind === 'holiday' ? company : null, wfhDay = company?.kind === 'wfh' ? company : null;
  const wfh = wfhDaysIn(company ? [company] : []);
  const leaveOf = (p: Person) => leaveOn(leaveDay, p.id, date, wfh);
  const mean = (rows: Rated[]) => {
    const r = rows.filter((t) => t.rating != null);
    return r.length ? r.reduce((s, t) => s + (t.rating as number), 0) / r.length : null;
  };
  // Side-by-side comparison of the two divisions, always company-wide.
  const divisions = (['tech', 'bd'] as const).map((d) => {
    const inD = new Set(everybody.filter((p) => p.division === d).map((p) => p.id));
    return {
      division: d,
      people: inD.size,
      teams: everyTeam.filter((t) => t.division === d).length,
      present: attAll.filter((a) => inD.has(a.user_id)).length,
      tasks: tasksAll.filter((t) => t.date === date && inD.has(t.user_id)).length,
      avg30: mean(tasksAll.filter((t) => inD.has(t.user_id))),
    };
  });
  const people = division ? everybody.filter((p) => p.division === division) : everybody;
  const teams = division ? everyTeam.filter((t) => t.division === division) : everyTeam;
  const scope = new Set(people.map((p) => p.id));
  const attDay = attAll.filter((a) => scope.has(a.user_id));
  const att7 = att14All.filter((a) => scope.has(a.user_id));
  const tasks30 = tasksAll.filter((t) => scope.has(t.user_id));
  const att = new Map(attDay.map((a) => [a.user_id, a]));
  const tasksDay = tasks30.filter((t) => t.date === date);
  const by = <T extends { user_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.user_id, [...(m.get(r.user_id) ?? []), r]);
    return m;
  };
  const dayBy = by(tasksDay), monthBy = by(tasks30);
  const avg = (rows: Rated[] = []) => {
    const r = rows.filter((t) => t.rating != null);
    return r.length ? r.reduce((s, t) => s + (t.rating as number), 0) / r.length : null;
  };
  const view = (p: Person) => ({
    ...p,
    attendance: att.get(p.id) ?? null,
    leave: leaveOf(p),
    tasks: dayBy.get(p.id)?.length ?? 0,
    rated: dayBy.get(p.id)?.filter((t) => t.rating != null).length ?? 0,
    avg: avg(dayBy.get(p.id)),
    avg30: avg(monthBy.get(p.id)),
  });
  const byId = new Map(people.map((p) => [p.id, p]));
  const teamViews = teams.map((t) => {
    const lead = t.lead_id && byId.get(t.lead_id) ? view(byId.get(t.lead_id)!) : null;
    const members = people.filter((p) => (p.role === 'employee' || p.role === 'intern') && p.team_id === t.id).map(view);
    const memberIds = new Set(members.map((m) => m.id));
    return { ...t, lead, members, avg30: avg(tasks30.filter((x) => memberIds.has(x.user_id))) };
  });
  const teamIds = new Set(teams.map((t) => t.id));
  const ledIds = new Set(teams.map((t) => t.lead_id).filter(Boolean));
  const unassigned = people.filter((p) => ((p.role === 'employee' || p.role === 'intern') && !teamIds.has(p.team_id as number)) || (p.role === 'lead' && !ledIds.has(p.id))).map(view);

  const presence = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(date, i - 13);
    return { date: d, value: new Set(att7.filter((a) => a.date === d).map((a) => a.user_id)).size };
  });
  const distribution = [1, 2, 3, 4, 5].map((n) => tasks30.filter((t) => t.rating === n).length);
  const ratedDay = tasksDay.filter((t) => t.rating != null);

  const off = (p: Person) => !!leaveOf(p);
  return {
    date,
    division,
    holiday,
    wfhDay,
    divisions,
    teams: teamViews,
    unassigned,
    everyone: [...teamViews.flatMap((t) => [...(t.lead ? [t.lead] : []), ...t.members]), ...unassigned],
    totals: {
      people: people.length,
      present: people.filter((p) => att.has(p.id)).length,
      working: people.filter((p) => att.has(p.id) && !att.get(p.id)!.punch_out).length,
      // on a holiday nobody is absent; approved leave, a half day or WFH is never counted as absent
      absent: holiday ? 0 : people.filter((p) => !att.has(p.id) && !off(p)).length,
      onLeave: people.filter((p) => !att.has(p.id) && off(p) && leaveOf(p) !== 'wfh').length,
      wfh: people.filter((p) => leaveOf(p) === 'wfh').length,
      tasks: tasksDay.length,
      rated: ratedDay.length,
      avg: avg(tasksDay),
      avg30: avg(tasks30),
    },
    trend: dailyAverages(tasks30, date, 14),
    presence,
    distribution,
    unratedOld: tasks30.filter((t) => t.rating == null && t.date < date && byId.get(t.user_id)?.role !== 'lead').length,
  };
}
export type Overview = Awaited<ReturnType<typeof companyOverview>>;

/** One person's last N days. */
export async function personHistory(userId: string, today: string, days = 30) {
  const from = addDays(today, -(days - 1));
  const [person, att, tasks, company, leave] = await Promise.all([profileById(userId), attendanceFor([userId], from, today), tasksFor([userId], from, today),
    holidaysIn(from, today), approvedLeave([userId], from, today)]);
  if (!person) return null;
  const team = person.role === 'lead' ? await leadTeam(person.id) : person.team_id ? await teamById(person.team_id) : null;
  const offDates = leave.flatMap((l) => Array.from({ length: (Date.parse(l.ends_on) - Date.parse(l.starts_on)) / 864e5 + 1 }, (_, i) => addDays(l.starts_on, i)))
    .filter((d) => d >= from && d <= today);
  const wfh = wfhDaysIn(company);
  const dates = [...new Set([...att.map((a) => a.date), ...tasks.map((t) => t.date), ...offDates, ...company.map((h) => h.day)])].sort().reverse();
  const rated = tasks.filter((t) => t.rating != null);
  return {
    person, team,
    stats: {
      daysPresent: att.length,
      hours: att.reduce((s, a) => s + (a.punch_out ? workedMs(a) / 36e5 : 0), 0),
      tasks: tasks.length,
      leaveDays: leave.filter((l) => l.kind !== 'wfh').reduce((s, l) => s + (l.kind === 'half' ? 0.5 : offDates.filter((d) => d >= l.starts_on && d <= l.ends_on).length), 0),
      rated: rated.length,
      avg: rated.length ? rated.reduce((s, t) => s + (t.rating as number), 0) / rated.length : null,
    },
    trend: dailyAverages(tasks, today, 14),
    days: dates.map((d) => ({
      date: d, attendance: att.find((a) => a.date === d) ?? null, tasks: tasks.filter((t) => t.date === d),
      leave: leaveOn(leave, userId, d, wfh), holiday: company.find((h) => h.day === d && h.kind === 'holiday')?.name ?? null,
    })),
  };
}
export type History = NonNullable<Awaited<ReturnType<typeof personHistory>>>;

/** Super admin: everybody (except super admins) plus teams. */
export async function directory() {
  const [users, teams] = await Promise.all([
    all<Profile & { created_at: string }>((a, b) => db().from('profiles').select('id, name, username, role, division, team_id, active, avatar_url, created_at')
      .neq('role', 'superadmin').order('active', { ascending: false }).order('name').range(a, b) as unknown as Res<Profile & { created_at: string }>),
    allTeams(),
  ]);
  const ledBy = new Map(teams.filter((t) => t.lead_id).map((t) => [t.lead_id as string, t]));
  return {
    users: users.map((u) => ({ ...u, leads_team: ledBy.get(u.id)?.name ?? null, leads_team_id: ledBy.get(u.id)?.id ?? null })),
    teams: teams.map((t) => ({ ...t, members: users.filter((u) => u.active && (u.role === 'employee' || u.role === 'intern') && u.team_id === t.id) })),
  };
}
export type Directory = Awaited<ReturnType<typeof directory>>;

export async function auditLog() {
  const { data, error } = await db().from('audit')
    .select('id, action, detail, at, actor:profiles!audit_actor_id_fkey(name)').order('id', { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return (data as unknown as { id: number; action: string; detail: string | null; at: string; actor: { name: string } | null }[]);
}

/* ---------------- CEO messages ---------------- */
const MSG_COLS = 'id, kind, body, created_at, read_at, done_at, sender:profiles!messages_from_id_fkey(name)';
type MsgRow = Omit<Message, 'from_name'> & { sender: { name: string } | null };
const toMsg = ({ sender, ...m }: MsgRow): Message => ({ ...m, from_name: sender?.name ?? null });

/** What someone still has to act on: open to-dos and notes not yet dismissed, newest first. */
// cached per request: the notifier and the page's inbox card read the same list
export const openMessages = cache(async (userId: string): Promise<Message[]> => {
  const { data, error } = await db().from('messages').select(MSG_COLS).eq('to_id', userId).is('done_at', null).order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data as unknown as MsgRow[]).map(toMsg);
});
/** Messages sent to one person, newest first: all of them for the CEO, only their own for a lead. */
export async function messagesTo(userId: string, fromId?: string): Promise<Message[]> {
  let q = db().from('messages').select(MSG_COLS).eq('to_id', userId);
  if (fromId) q = q.eq('from_id', fromId);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(30);
  if (error) throw new Error(error.message);
  return (data as unknown as MsgRow[]).map(toMsg);
}

/* ---------------- incentive sprints ---------------- */
/** Runs a sprint loader; null means the sprint tables don't exist yet (migration 20261208000000_sprints.sql). */
async function ready<T>(load: () => Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (e) {
    if (e instanceof NotSetUp) return null;
    throw e;
  }
}

const SPRINT_COLS = 'id, lead_id, starts_on, ends_on, trainee_kpi, extras, notes, status, submitted_at, reviewed_at, amount, review_note, reviewer:profiles!sprints_reviewed_by_fkey(name)';
type SprintRow = Omit<Sprint, 'reviewer_name'> & { reviewer: { name: string } | null };
const toSprint = ({ reviewer, ...s }: SprintRow): Sprint => ({ ...s, reviewer_name: reviewer?.name ?? null });

const allProjects = () => all<Project>((a, b) =>
  db().from('projects').select('id, name, kind, client, archived, created_by').order('name').range(a, b) as unknown as Res<Project>);
const targetsOf = (sprintIds: number[]) => sprintIds.length
  ? all<SprintTarget>((a, b) => db().from('sprint_targets').select('id, sprint_id, project_id, milestone, title, done_on, evidence')
    .in('sprint_id', sprintIds).order('id').range(a, b) as unknown as Res<SprintTarget>)
  : Promise.resolve([]);
/** Sprints starting from `from` to the last sprint of `start`'s month: the KPI window plus the month's total. */
const sprintsFrom = (from: string, start: string, leadId?: string) => all<SprintRow>((a, b) => {
  let q = db().from('sprints').select(SPRINT_COLS).gte('starts_on', from).lte('starts_on', start.slice(0, 8) + '21');
  if (leadId) q = q.eq('lead_id', leadId);
  return q.order('id').range(a, b) as unknown as Res<SprintRow>;
}).then((rows) => rows.map(toSprint));

/** The five sprints ending with `start`, oldest first: "internal project progress within the last five consecutive sprints". */
const lastFive = (start: string) => {
  const w = [start];
  while (w.length < 5) w.unshift(sprintBefore(w[0]));
  return w;
};
/** The claim form's KPIs that the targets answer. `win` = one lead's targets across their last five sprints. */
function kpisOf(sprintId: number | undefined, win: SprintTarget[], kindOf: Map<number, ProjectKind>) {
  const done = win.filter((t) => t.done_on);
  const internal = (t: SprintTarget) => kindOf.get(t.project_id) === 'internal' || kindOf.get(t.project_id) === 'tool';
  const now = done.filter((t) => t.sprint_id === sprintId);
  return { client: now.some((t) => kindOf.get(t.project_id) === 'client'), internal: now.some(internal), internal5: done.some(internal) };
}
export type SprintKpis = ReturnType<typeof kpisOf>;
const approvedIn = (sprints: Sprint[], month: string) =>
  sprints.filter((s) => s.status === 'approved' && s.starts_on.startsWith(month)).reduce((n, s) => n + (s.amount ?? 0), 0);

/** One lead's sprint: their projects, the claim and its targets, the KPIs, the month's approved total and recent claims. */
export const leadSprint = (leadId: string, start: string) => ready(async () => {
  const win = lastFive(start);
  const [projects, picks, sprints, recent] = await Promise.all([
    allProjects(),
    all<{ project_id: number }>((a, b) => db().from('lead_projects').select('project_id').eq('lead_id', leadId).order('id').range(a, b) as unknown as Res<{ project_id: number }>),
    sprintsFrom(win[0], start, leadId),
    all<SprintRow>(() => db().from('sprints').select(SPRINT_COLS).eq('lead_id', leadId).order('starts_on', { ascending: false }).limit(6) as unknown as Res<SprintRow>),
  ]);
  const targets = await targetsOf(sprints.filter((s) => s.starts_on <= start).map((s) => s.id));
  const sprint = sprints.find((s) => s.starts_on === start) ?? null;
  return {
    projects,
    picked: picks.map((p) => p.project_id),
    sprint,
    targets: targets.filter((t) => t.sprint_id === sprint?.id),
    kpis: kpisOf(sprint?.id, targets, new Map(projects.map((p) => [p.id, p.kind]))),
    monthTotal: approvedIn(sprints, start.slice(0, 7)),
    history: recent.map(toSprint),
  };
});
export type LeadSprint = NonNullable<Awaited<ReturnType<typeof leadSprint>>>;

/** The CEO's board: every active lead's claim for one sprint, every claim waiting for review, and all projects with their leads. */
export const sprintBoard = (start: string) => ready(async () => {
  const win = lastFive(start);
  type QueueRow = SprintRow & { lead: { name: string; avatar_url: string | null } | null };
  const [leads, teams, projects, picks, sprints, queue] = await Promise.all([
    all<Person>((a, b) => db().from('profiles').select('id, name, username, role, division, team_id, avatar_url')
      .eq('active', true).eq('role', 'lead').order('name').range(a, b) as unknown as Res<Person>),
    allTeams(),
    allProjects(),
    all<{ lead_id: string; project_id: number }>((a, b) => db().from('lead_projects').select('lead_id, project_id').order('id').range(a, b) as unknown as Res<{ lead_id: string; project_id: number }>),
    sprintsFrom(win[0], start),
    all<QueueRow>((a, b) => db().from('sprints').select(`${SPRINT_COLS}, lead:profiles!sprints_lead_id_fkey(name, avatar_url)`)
      .eq('status', 'submitted').order('submitted_at').order('id').range(a, b) as unknown as Res<QueueRow>),
  ]);
  const inWin = sprints.filter((s) => s.starts_on <= start);
  const targets = await targetsOf(inWin.map((s) => s.id));
  const kindOf = new Map(projects.map((p) => [p.id, p.kind]));
  const teamOf = new Map(teams.filter((t) => t.lead_id).map((t) => [t.lead_id as string, t.name]));
  const byId = new Map(leads.map((l) => [l.id, l]));
  return {
    rows: leads.map((lead) => {
      const ids = new Set(inWin.filter((s) => s.lead_id === lead.id).map((s) => s.id));
      const win5 = targets.filter((t) => ids.has(t.sprint_id));
      const sprint = inWin.find((s) => s.lead_id === lead.id && s.starts_on === start) ?? null;
      const now = win5.filter((t) => t.sprint_id === sprint?.id);
      return {
        lead, team: teamOf.get(lead.id) ?? null, sprint,
        targets: now.length, done: now.filter((t) => t.done_on).length,
        kpis: kpisOf(sprint?.id, win5, kindOf),
        monthTotal: approvedIn(sprints.filter((s) => s.lead_id === lead.id), start.slice(0, 7)),
      };
    }),
    queue: queue.map(({ lead, ...s }) => ({ sprint: toSprint(s), name: lead?.name ?? 'Former lead', avatar: lead?.avatar_url ?? null })),
    projects: projects.map((p) => ({ ...p, leads: picks.filter((x) => x.project_id === p.id).flatMap((x) => byId.get(x.lead_id) ?? []) })),
  };
});
export type SprintBoard = NonNullable<Awaited<ReturnType<typeof sprintBoard>>>;

/* ---------------- leave, WFH, holidays, punch corrections ---------------- */
// Until migration 20261211000000_leave_corrections.sql runs these tables don't exist: the attendance screens then read no
// leave and no holidays (everyone not punched in stays absent), and the Leave page asks for the migration.
const orNone = async <T>(load: () => Promise<T[]>) => (await ready(load)) ?? [];
export type DayOff = Pick<LeaveRequest, 'user_id' | 'kind' | 'starts_on' | 'ends_on'>;

type DayRow = Omit<Holiday, 'kind'> & { kind?: DayKind };
/** Company days in [from, to]: holidays and work-from-home days. select *: until migration 20261212000000_company_wfh_days.sql
 *  runs there is no kind column, and every company day is a holiday. */
export const holidaysIn = (from: string, to: string) => orNone(async () => (await all<DayRow>((a, b) =>
  db().from('holidays').select('*').gte('day', from).lte('day', to).order('day').range(a, b) as unknown as Res<DayRow>))
  .map(({ day, name, kind }): Holiday => ({ day, name, kind: kind ?? 'holiday' })));
/** The company's work-from-home days among these, for leaveOn. */
export const wfhDaysIn = (days: Holiday[]) => new Set(days.filter((h) => h.kind === 'wfh').map((h) => h.day));
/** Approved leave and WFH that touches [from, to]. */
export const approvedLeave = (userIds: string[] | null, from: string, to: string) => orNone(() => all<DayOff>((a, b) => {
  let q = db().from('leave_requests').select('user_id, kind, starts_on, ends_on').eq('status', 'approved').lte('starts_on', to).gte('ends_on', from);
  if (userIds) q = q.in('user_id', userIds.length ? userIds : ['00000000-0000-0000-0000-000000000000']);
  return q.order('starts_on').range(a, b) as unknown as Res<DayOff>;
}));

const LEAVE_COLS = 'id, user_id, kind, starts_on, ends_on, reason, status, decided_at, decision_note, created_at, decider:profiles!leave_requests_decided_by_fkey(name)';
const FIX_COLS = 'id, user_id, date, want_in, want_out, reason, status, decided_at, decision_note, created_at, decider:profiles!corrections_decided_by_fkey(name)';
type Decided<T> = Omit<T, 'decided_by_name'> & { decider: { name: string } | null };
const decided = <T,>({ decider, ...r }: Decided<T>) => ({ ...r, decided_by_name: decider?.name ?? null }) as T;
type Who = { name: string; avatar_url: string | null; role: Profile['role']; team_id: number | null };
type SetWfh = Pick<LeaveRequest, 'id' | 'user_id' | 'starts_on' | 'ends_on' | 'decision_note' | 'decided_at' | 'created_at' | 'decided_by_name'>;
type WithWho<T> = Decided<T> & { who: Who | null };

/** Everything the Leave page shows one viewer. Null until the migration has run. */
export const leaveDesk = (viewer: Profile, today: string, month: string) => ready(async () => {
  const worker = viewer.role === 'lead' || viewer.role === 'employee' || viewer.role === 'intern';
  const boss = viewer.role === 'admin' || viewer.role === 'superadmin';
  const team = viewer.role === 'lead' ? await leadTeam(viewer.id) : null;
  const first = month + '-01', last = addDays(addDays(first, 32).slice(0, 8) + '01', -1);
  const yearStart = today.slice(0, 4) + '-01-01';
  // the CEO and the super admin also get what was set for the last BACKDATE days, so a day marked by mistake can be undone
  const back = boss ? addDays(today, -BACKDATE) : today;
  const queueOf = <T,>(table: 'leave_requests' | 'corrections', cols: string) => (boss || team)
    ? all<WithWho<T>>((a, b) => db().from(table).select(`${cols}, who:profiles!${table}_user_id_fkey(name, avatar_url, role, team_id)`)
      .eq('status', 'pending').neq('user_id', viewer.id).order('created_at').range(a, b) as unknown as Res<WithWho<T>>)
    : Promise.resolve([] as WithWho<T>[]);
  const [myLeave, myFixes, leaveQ, fixQ, holidays, monthLeave, recent, people, teams, setWfh] = await Promise.all([
    worker ? all<Decided<LeaveRequest>>(() => db().from('leave_requests').select(LEAVE_COLS).eq('user_id', viewer.id)
      .or(`starts_on.gte.${yearStart},status.eq.pending`).order('starts_on', { ascending: false }).limit(60) as unknown as Res<Decided<LeaveRequest>>) : [],
    worker ? all<Decided<Correction>>(() => db().from('corrections').select(FIX_COLS).eq('user_id', viewer.id)
      .order('created_at', { ascending: false }).limit(20) as unknown as Res<Decided<Correction>>) : [],
    queueOf<LeaveRequest>('leave_requests', LEAVE_COLS),
    queueOf<Correction>('corrections', FIX_COLS),
    holidaysIn(first < back ? first : back, addDays(today, 365) > last ? addDays(today, 365) : last), // the month, and the year ahead
    approvedLeave(null, first, last),
    worker ? attendanceFor([viewer.id], addDays(today, -30), today) : [],
    activePeople(),
    boss ? allTeams() : [],
    // work from home that hasn't ended, or ended at most BACKDATE days ago; the ones the CEO or the super admin set by hand are
    // kept below (addedByHand)
    boss ? all<Decided<SetWfh>>((a, b) => db().from('leave_requests').select('id, user_id, starts_on, ends_on, decision_note, decided_at, created_at, decider:profiles!leave_requests_decided_by_fkey(name)')
      .eq('kind', 'wfh').eq('status', 'approved').gte('ends_on', back).order('starts_on').range(a, b) as unknown as Res<Decided<SetWfh>>) : [],
  ]);
  // a lead decides for their own team's employees and interns; the CEO and the super admin for anyone
  const mine = (w: Who | null) => !!w && (boss || (!!team && (w.role === 'employee' || w.role === 'intern') && w.team_id === team.id));
  const named = <T,>(rows: WithWho<T>[]) => rows.filter((r) => mine(r.who)).map(({ who, ...r }) => ({ ...decided<T>(r as unknown as Decided<T>), name: who!.name, avatar: who!.avatar_url }));
  const nameOf = new Map(people.map((p) => [p.id, p]));
  const leave = myLeave.map((r) => decided<LeaveRequest>(r));
  // one entry each time WFH was set by hand: the same moment and the same days, for one or many people
  const batches = new Map<string, { key: string; from: string; to: string; note: string | null; by: string | null; people: { id: number; name: string; avatar: string | null }[] }>();
  for (const r of setWfh.map((x) => decided<SetWfh>(x))) {
    const p = nameOf.get(r.user_id);
    if (!p || !addedByHand(r)) continue;
    const key = `${r.created_at}|${r.starts_on}|${r.ends_on}`;
    const b = batches.get(key) ?? { key, from: r.starts_on, to: r.ends_on, note: r.decision_note, by: r.decided_by_name, people: [] };
    b.people.push({ id: r.id, name: p.name, avatar: p.avatar_url });
    batches.set(key, b);
  }
  const fixQueue = named<Correction>(fixQ);
  // the day each correction would change, as it stands now, so the approver sees what was punched
  const dates = fixQueue.map((c) => c.date).sort();
  const fixDays = dates.length ? await attendanceFor([...new Set(fixQueue.map((c) => c.user_id))], dates[0], dates.at(-1)!) : [];
  return {
    team,
    myLeave: leave,
    myFixes: myFixes.map((r) => decided<Correction>(r)),
    leaveQueue: named<LeaveRequest>(leaveQ),
    fixQueue: fixQueue.map((c) => ({ ...c, day: fixDays.find((d) => d.user_id === c.user_id && d.date === c.date) ?? null })),
    holidays,
    month: monthLeave.flatMap((l) => {
      const p = nameOf.get(l.user_id);
      return p ? [{ ...l, name: p.name, avatar: p.avatar_url, teamId: p.team_id, role: p.role }] : [];
    }),
    // what they asked for and got; work from home set for them by hand isn't theirs to count
    used: leave.filter((r) => r.status === 'approved' && r.starts_on >= yearStart && !addedByHand(r)),
    recent,
    // the CEO and the super admin: everyone who punches in, by team, to set work from home for; and what is set
    people: boss ? people.map(({ id, name, role, team_id, avatar_url }) => ({ id, name, role, teamId: team_id, avatar: avatar_url })) : [],
    teams: teams.map(({ id, name, lead_id }) => ({ id, name, leadId: lead_id })),
    setWfh: [...batches.values()].map((b) => ({ ...b, people: b.people.sort((x, y) => x.name.localeCompare(y.name)) })),
  };
});
export type LeaveDesk = NonNullable<Awaited<ReturnType<typeof leaveDesk>>>;

/** How many requests wait for this viewer: for the dashboards' attention lists. 0 before the migration. */
export const pendingFor = cache(async (viewer: Profile) => {
  const boss = viewer.role === 'admin' || viewer.role === 'superadmin';
  const team = viewer.role === 'lead' ? await leadTeam(viewer.id) : null;
  if (!boss && !team) return 0;
  const ids = team ? (await teamMembers(team.id)).map((p) => p.id) : null;
  if (ids && !ids.length) return 0;
  const count = async (table: string) => {
    let q = db().from(table).select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('user_id', viewer.id);
    if (ids) q = q.in('user_id', ids);
    const { count: n, error } = await q;
    if (error && dbError(error) instanceof NotSetUp) return 0;
    if (error) throw new Error(error.message);
    return n ?? 0;
  };
  const [a, b] = await Promise.all([count('leave_requests'), count('corrections')]);
  return a + b;
});

/* ---------------- project modules ---------------- */
// Modules, the team and the client conversation of each project. Until migration 20261214000000_project_modules.sql runs
// these come back empty, so the portal and the sprint pages keep working.
type Someone = { id: string; name: string; avatar_url: string | null; active: boolean };
type ModuleRow = ProjectModule & { owner: Someone | null };
type MemberRow = { project_id: number; role: string; person: Someone | null };
type NoteRow = { id: number; project_id: number; body: string; created_at: string; author_id: string | null; client_id: string | null;
  author: { name: string; avatar_url: string | null } | null; client: { name: string; company: string } | null };

/** Rows from a table that may not exist yet: null before its migration. */
async function soft<T>(load: () => Promise<T[]>): Promise<T[] | null> {
  try { return await load(); } catch (e) { if (e instanceof NotSetUp) return null; throw e; }
}
async function projectParts(ids: number[]) {
  if (!ids.length) return { ready: true, modules: [] as ModuleRow[], members: [] as MemberRow[], notes: [] as NoteRow[] };
  const [modules, members, notes] = await Promise.all([
    soft(() => all<ModuleRow>((a, b) => db().from('project_modules')
      .select('id, project_id, name, details, status, progress, owner_id, due_on, updated_at, owner:profiles!project_modules_owner_id_fkey(id, name, avatar_url, active)')
      .in('project_id', ids).order('id').range(a, b) as unknown as Res<ModuleRow>)),
    soft(() => all<MemberRow>((a, b) => db().from('project_members').select('project_id, role, person:profiles!project_members_user_id_fkey(id, name, avatar_url, active)')
      .in('project_id', ids).order('id').range(a, b) as unknown as Res<MemberRow>)),
    soft(() => all<NoteRow>((a, b) => db().from('project_notes')
      .select('id, project_id, body, created_at, author_id, client_id, author:profiles!project_notes_author_id_fkey(name, avatar_url), client:clients(name, company)')
      .in('project_id', ids).order('created_at').order('id').range(a, b) as unknown as Res<NoteRow>)),
  ]);
  return { ready: modules !== null, modules: modules ?? [], members: members ?? [], notes: notes ?? [] };
}
type Parts = Awaited<ReturnType<typeof projectParts>>;
export type TeamMember = { id: string; name: string; avatar_url: string | null; role: string; lead: boolean; owns: string[] };
export type ModuleView = Omit<ProjectModule, 'project_id' | 'owner_id'> & { owner: { id: string; name: string; avatar_url: string | null } | null };
export type NoteView = { id: number; body: string; created_at: string; who: string; avatar: string | null; fromClient: boolean; mine: boolean };

/** One project's modules, team (leads first, then members, each with the modules they are in charge of) and conversation.
 *  `me` marks the viewer's own notes. People who were deactivated drop out; a module they ran shows nobody in charge. */
function partsOf(projectId: number, parts: Parts, leads: Omit<Someone, 'active'>[], me: string) {
  const modules: ModuleView[] = parts.modules.filter((m) => m.project_id === projectId).map(({ id, name, details, status, progress, due_on, updated_at, owner }) =>
    ({ id, name, details, status, progress, due_on, updated_at, owner: owner?.active ? { id: owner.id, name: owner.name, avatar_url: owner.avatar_url } : null }));
  const team = new Map<string, TeamMember>(leads.map((l) => [l.id, { id: l.id, name: l.name, avatar_url: l.avatar_url, role: 'Team lead', lead: true, owns: [] }]));
  for (const { person, role } of parts.members.filter((m) => m.project_id === projectId && m.person?.active)) {
    const lead = team.get(person!.id);
    team.set(person!.id, { id: person!.id, name: person!.name, avatar_url: person!.avatar_url, role: lead ? `Team lead · ${role}` : role, lead: !!lead, owns: [] });
  }
  for (const m of modules) {
    if (!m.owner) continue;
    if (!team.has(m.owner.id)) team.set(m.owner.id, { ...m.owner, role: '', lead: false, owns: [] });
    team.get(m.owner.id)!.owns.push(m.name);
  }
  const notes: NoteView[] = parts.notes.filter((n) => n.project_id === projectId).map((n) => ({
    id: n.id, body: n.body, created_at: n.created_at, fromClient: !!n.client_id,
    who: n.author?.name ?? (n.client ? `${n.client.name} · ${n.client.company}` : 'Removed person'), avatar: n.author?.avatar_url ?? null,
    mine: n.author_id === me || n.client_id === me,
  }));
  return { modules, team: [...team.values()], notes };
}

/** The staff page of one project: its modules, team and client conversation, who may change them, and the people to pick from.
 *  Null when the project doesn't exist or this viewer is neither the CEO, the super admin nor a lead on it. */
export const projectDesk = cache((projectId: number, viewer: Profile) => ready(async () => {
  const [project, leadRows, follows, people] = await Promise.all([
    one<Project>(db().from('projects').select('id, name, kind, client, archived, created_by').eq('id', projectId).maybeSingle()),
    all<LeadLink>((a, b) => db().from('lead_projects').select('project_id, lead:profiles!lead_projects_lead_id_fkey(id, name, avatar_url, active)')
      .eq('project_id', projectId).order('id').range(a, b) as unknown as Res<LeadLink>),
    soft(() => all<{ client: { name: string; company: string; active: boolean } | null }>((a, b) => db().from('client_projects').select('client:clients(name, company, active)')
      .eq('project_id', projectId).order('id').range(a, b) as unknown as Res<{ client: { name: string; company: string; active: boolean } | null }>)),
    all<Pick<Profile, 'id' | 'name' | 'role' | 'avatar_url' | 'team_id'>>((a, b) => db().from('profiles').select('id, name, role, avatar_url, team_id').eq('active', true).neq('role', 'superadmin')
      .order('name').range(a, b) as unknown as Res<Pick<Profile, 'id' | 'name' | 'role' | 'avatar_url' | 'team_id'>>),
  ]);
  const leads = leadRows.filter((l) => l.lead?.active).map((l) => l.lead!);
  const boss = viewer.role === 'admin' || viewer.role === 'superadmin';
  if (!project || (!boss && !leads.some((l) => l.id === viewer.id))) return null;
  const parts = await projectParts([projectId]);
  const ownTeam = viewer.role === 'lead' ? await leadTeam(viewer.id) : null;
  return {
    project, leads, ready: parts.ready, ...partsOf(projectId, parts, leads, viewer.id),
    members: parts.members.filter((m) => m.person?.active).map((m) => ({ id: m.person!.id, role: m.role })),
    clients: (follows ?? []).flatMap((f) => (f.client?.active ? [`${f.client.name} (${f.client.company})`] : [])),
    people: boss ? people : people.filter((u) => u.id === viewer.id || (ownTeam && u.team_id === ownTeam.id && ['employee', 'intern'].includes(u.role))),
  };
}));
export type ProjectDesk = NonNullable<Awaited<ReturnType<typeof projectDesk>>>;

/** Staff workspaces: members can report only on projects run by their current active team lead. */
export const staffProjects = cache(async (viewer: Profile) => {
  if (!viewer.active || !['lead', 'employee', 'intern'].includes(viewer.role)) return [];
  const team = viewer.role === 'lead' ? null : viewer.team_id ? await teamById(viewer.team_id) : null;
  const leadId = viewer.role === 'lead' ? viewer.id : team?.lead_id;
  if (!leadId) return [];
  const lead = await profileById(leadId);
  if (!lead?.active || lead.role !== 'lead') return [];
  type Row = { project: { id: number; name: string; archived: boolean } | null };
  const rows = await all<Row>((a, b) => db().from('lead_projects').select('project:projects(id, name, archived)')
    .eq('lead_id', leadId).order('id').range(a, b) as unknown as Res<Row>);
  return rows.flatMap((r) => r.project && !r.project.archived && (viewer.role === 'lead' || canRecordTeamWork(viewer, team, [leadId])) ? [{ id: r.project.id, name: r.project.name }] : []);
});

export const workerProjectDesk = cache(async (projectId: number, viewer: Profile) => {
  if (!['employee', 'intern'].includes(viewer.role)) return null;
  const project = (await staffProjects(viewer)).find((p) => p.id === projectId);
  if (!project) return null;
  const parts = await projectParts([projectId]);
  const view = partsOf(projectId, parts, [], viewer.id);
  return { project, ready: parts.ready, modules: view.modules.filter((m) => m.owner?.id === viewer.id),
    phases: view.modules.filter((m) => /^Phase\s+\d+\s*[-–:]/i.test(m.name)).map((m) => ({ id: m.id, name: m.name })),
    notes: view.notes.filter((n) => n.mine && n.body.startsWith('Work update:')) };
});

/** The lead's view uses the same saved tasks as member workspaces and client progress. */
export const leadProjectProgress = cache(async (viewer: Profile, today: string, projectId?: number) => {
  if (!viewer.active || viewer.role !== 'lead') return null;
  const [projects, team] = await Promise.all([staffProjects(viewer), leadTeam(viewer.id)]);
  const selected = projectId == null ? projects : projects.filter((p) => p.id === projectId);
  const members = team ? await teamMembers(team.id) : [];
  const parts = await projectParts(selected.map((p) => p.id));
  const memberIds = new Set(members.map((m) => m.id));
  const tasks = parts.modules.filter((m) => !isPhase(m.name) && m.owner?.active && memberIds.has(m.owner.id)).map((m) => ({
    id: m.id, projectId: m.project_id, projectName: selected.find((p) => p.id === m.project_id)!.name,
    name: m.name, ownerId: m.owner!.id, ownerName: m.owner!.name, status: m.status, progress: m.progress, due_on: m.due_on, updated_at: m.updated_at,
  }));
  return { ready: parts.ready, ...summarizeTeamProgress(tasks, today), tasks,
    members: members.map((m) => ({ id: m.id, name: m.name, ...summarizeTeamProgress(tasks.filter((t) => t.ownerId === m.id), today) })) };
});
export type LeadProjectProgress = NonNullable<Awaited<ReturnType<typeof leadProjectProgress>>>;

/* ---------------- client portal ---------------- */
// Until migration 20261213000000_client_portal.sql runs there are no client tables: nobody is a client, and the Clients tab
// asks for the migration.
const CLIENT_COLS = 'id, username, name, company, active';
const REQUEST_COLS = 'id, client_id, name, details, wanted_by, status, project_id, decided_at, decision_note, created_at';

/** A client's account (active or not), or null. */
export const clientById = cache(async (id: string): Promise<ClientAccount | null> => {
  const { data, error } = await db().from('clients').select(CLIENT_COLS).eq('id', id).maybeSingle();
  if (error && dbError(error) instanceof NotSetUp) return null;
  if (error) throw new Error(error.message);
  return data as ClientAccount | null;
});

type PortalTarget = Pick<SprintTarget, 'id' | 'project_id' | 'milestone' | 'title' | 'done_on'> & { sprint: { starts_on: string; lead_id: string } | null };
type LeadLink = { project_id: number; lead: { id: string; name: string; avatar_url: string | null; active: boolean } | null };
export type PlannedItem = { id: number; title: string; milestone: Milestone };

/** What a client sees of the projects given to them, read from the leads' sprint targets: the stages and progress, the
 *  leads, what was delivered (newest first) and what is planned this sprint and next. Never evidence, claims or amounts. */
export const clientPortal = cache((clientId: string, today: string) => ready(async () => {
  const [links, requests] = await Promise.all([
    all<{ project_id: number }>((a, b) => db().from('client_projects').select('project_id').eq('client_id', clientId).order('id').range(a, b) as unknown as Res<{ project_id: number }>),
    all<ProjectRequest>((a, b) => db().from('client_requests').select(REQUEST_COLS).eq('client_id', clientId).order('created_at', { ascending: false }).range(a, b) as unknown as Res<ProjectRequest>),
  ]);
  const ids = links.map((l) => l.project_id);
  const [projects, leads, targets] = ids.length ? await Promise.all([
    all<Project>((a, b) => db().from('projects').select('id, name, kind, client, archived, created_by').in('id', ids).order('name').range(a, b) as unknown as Res<Project>),
    all<LeadLink>((a, b) => db().from('lead_projects').select('project_id, lead:profiles!lead_projects_lead_id_fkey(id, name, avatar_url, active)')
      .in('project_id', ids).order('id').range(a, b) as unknown as Res<LeadLink>),
    all<PortalTarget>((a, b) => db().from('sprint_targets').select('id, project_id, milestone, title, done_on, sprint:sprints(starts_on, lead_id)')
      .in('project_id', ids).order('id').range(a, b) as unknown as Res<PortalTarget>),
  ]) : [[], [], []];
  const parts = await projectParts(ids);
  const leadIds = [...new Set(leads.flatMap((l) => l.lead?.active ? [l.lead.id] : []))];
  const teams = leadIds.length ? await all<Pick<Team, 'id' | 'lead_id'>>((a, b) => db().from('teams').select('id, lead_id')
    .in('lead_id', leadIds).order('id').range(a, b) as unknown as Res<Pick<Team, 'id' | 'lead_id'>>) : [];
  const teamPeople = teams.length ? await all<Pick<Profile, 'id' | 'name' | 'team_id'>>((a, b) => db().from('profiles').select('id, name, team_id')
    .in('team_id', teams.map((t) => t.id)).eq('active', true).in('role', ['employee', 'intern']).order('name').range(a, b) as unknown as Res<Pick<Profile, 'id' | 'name' | 'team_id'>>) : [];
  const now = sprintOf(today).start, next = sprintAfter(now);
  return {
    sprints: { now, next },
    projects: projects.sort((a, b) => Number(a.archived) - Number(b.archived)).map((p) => {
      const myLeads = leads.filter((l) => l.project_id === p.id && l.lead?.active).map((l) => l.lead!);
      const projectLeadIds = new Set(myLeads.map((l) => l.id));
      const mine = targets.filter((t) => t.project_id === p.id && t.sprint && projectLeadIds.has(t.sprint.lead_id));
      // a target two leads both set (or one carried into the next sprint) is listed once
      const planned = (start: string) => [...new Map(mine.filter((t) => !t.done_on && t.sprint?.starts_on === start)
        .map((t): [string, PlannedItem] => [`${t.milestone}:${t.title.trim().toLowerCase()}`, { id: t.id, title: t.title, milestone: t.milestone }])).values()];
      const teamIds = new Set(teams.filter((t) => t.lead_id && projectLeadIds.has(t.lead_id)).map((t) => t.id));
      const workOwners: WorkOwner[] = [...myLeads.map((l) => ({ id: l.id, name: l.name, lead: true })),
        ...teamPeople.filter((u) => u.team_id && teamIds.has(u.team_id)).map((u) => ({ id: u.id, name: u.name, lead: false }))];
      const projectParts = partsOf(p.id, parts, myLeads, clientId);
      const scopedModules = assignedProjectModules(projectParts.modules, workOwners);
      const allowedOwners = new Set(workOwners.map((o) => o.id));
      return {
        id: p.id, name: p.name, archived: p.archived,
        stages: projectStages(mine),
        targets: mine.map(({ id, title, milestone, done_on, sprint }) => ({ id, title, milestone, done_on, owner: myLeads.find((l) => l.id === sprint?.lead_id)! })),
        leads: myLeads.map((l) => ({ name: l.name, avatar_url: l.avatar_url })),
        ...projectParts,
        modules: scopedModules,
        team: projectParts.team.filter((person) => allowedOwners.has(person.id)).map((person) => ({ ...person,
          owns: scopedModules.filter((module) => module.owner?.id === person.id).map((module) => module.name) })),
        workOwners,
        delivered: mine.filter((t) => t.done_on).map((t) => ({ id: t.id, title: t.title, milestone: t.milestone, done_on: t.done_on as string }))
          .sort((a, b) => b.done_on.localeCompare(a.done_on) || b.id - a.id),
        planned: { now: planned(now), next: planned(next) },
      };
    }),
    requests,
  };
}));
export type ClientPortal = NonNullable<Awaited<ReturnType<typeof clientPortal>>>;
export type PortalProject = ClientPortal['projects'][number];

type RequestRow = ProjectRequest & { client: { name: string; company: string } | null; decider?: { name: string } | null };
const toRequest = ({ client, decider, ...r }: RequestRow) => ({ ...r, client_name: client?.name ?? 'Removed client', company: client?.company ?? '', decided_by_name: decider?.name ?? null });

/** The Clients tab: every client with the projects they see, every project, requests waiting (oldest first) and the latest answered. */
export const clientsDesk = () => ready(async () => {
  const [clients, links, projects, waiting, answered] = await Promise.all([
    all<ClientAccount & { created_at: string }>((a, b) => db().from('clients').select(`${CLIENT_COLS}, created_at`)
      .order('active', { ascending: false }).order('company').order('name').range(a, b) as unknown as Res<ClientAccount & { created_at: string }>),
    all<{ client_id: string; project_id: number }>((a, b) => db().from('client_projects').select('client_id, project_id').order('id').range(a, b) as unknown as Res<{ client_id: string; project_id: number }>),
    allProjects(),
    all<RequestRow>((a, b) => db().from('client_requests').select(`${REQUEST_COLS}, client:clients(name, company)`)
      .eq('status', 'waiting').order('created_at').range(a, b) as unknown as Res<RequestRow>),
    db().from('client_requests').select(`${REQUEST_COLS}, client:clients(name, company), decider:profiles!client_requests_decided_by_fkey(name)`)
      .neq('status', 'waiting').order('decided_at', { ascending: false }).limit(12),
  ]);
  if (answered.error) throw dbError(answered.error);
  return {
    clients: clients.map((c) => ({ ...c, projects: links.filter((l) => l.client_id === c.id).map((l) => l.project_id) })),
    projects,
    waiting: waiting.map(toRequest),
    answered: (answered.data as unknown as RequestRow[]).map(toRequest),
  };
});
export type ClientsDesk = NonNullable<Awaited<ReturnType<typeof clientsDesk>>>;

/** Client requests waiting for the CEO or the super admin: the count on the Clients tab. 0 before the migration. */
export const waitingRequests = cache(async () => {
  const { count, error } = await db().from('client_requests').select('id', { count: 'exact', head: true }).eq('status', 'waiting');
  if (error && dbError(error) instanceof NotSetUp) return 0;
  if (error) throw new Error(error.message);
  return count ?? 0;
});

/* ---------------- my modules ---------------- */
export type MyModule = ModuleView & { project: { id: number; name: string } };
/** The modules someone is in charge of and hasn't finished, soonest due first. [] before migration 20261214000000. */
export const myModules = cache(async (userId: string): Promise<MyModule[]> => {
  type Row = ProjectModule & { project: { id: number; name: string; archived: boolean } | null };
  const rows = await soft(() => all<Row>((a, b) => db().from('project_modules')
    .select('id, project_id, name, details, status, progress, owner_id, due_on, updated_at, project:projects(id, name, archived)')
    .eq('owner_id', userId).neq('status', 'done').order('id').range(a, b) as unknown as Res<Row>));
  return (rows ?? []).filter((r) => r.project && !r.project.archived)
    .map(({ id, name, details, status, progress, due_on, updated_at, project }) => ({ id, name, details, status, progress, due_on, updated_at, owner: null, project: { id: project!.id, name: project!.name } }))
    .sort((a, b) => (a.due_on ?? '9999').localeCompare(b.due_on ?? '9999') || a.id - b.id);
});

/* ---------------- business development ---------------- */
// Until migration 20261215000000_bd_pipeline.sql runs, the pipeline loader is null and the summaries are empty.
const DEAL_COLS = 'id, company, contact, need, stage, value, owner_id, next_step, follow_up_on, lost_reason, closed_on, project_id, created_by, updated_at';
type DealRow = Deal & { owner: { name: string; avatar_url: string | null } | null };
type TouchRow = { id: number; deal_id: number; kind: TouchKind; body: string; created_at: string; author: { name: string } | null };
export type TouchView = { id: number; kind: TouchKind; body: string; created_at: string; who: string };
export type DealView = Deal & { owner_name: string | null; owner_avatar: string | null; touches: TouchView[] };
const toDeal = ({ owner, ...d }: DealRow, touches: TouchView[] = []): DealView => ({ ...d, owner_name: owner?.name ?? null, owner_avatar: owner?.avatar_url ?? null, touches });
const dealsQuery = () => db().from('bd_deals').select(`${DEAL_COLS}, owner:profiles!bd_deals_owner_id_fkey(name, avatar_url)`);

/** The pipeline: every open deal, and those won or lost in the last 90 days, each with its log; the BD people to assign;
 *  and the numbers: open value, won this month, win rate over 90 days and follow-ups due. */
export const pipeline = cache((today: string) => ready(async () => {
  const since = addDays(today, -90), monthStart = today.slice(0, 8) + '01';
  const [open, closed, people] = await Promise.all([
    all<DealRow>((a, b) => dealsQuery().not('stage', 'in', '(won,lost)').order('follow_up_on', { nullsFirst: false }).order('id').range(a, b) as unknown as Res<DealRow>),
    all<DealRow>((a, b) => dealsQuery().in('stage', ['won', 'lost']).gte('closed_on', since).order('closed_on', { ascending: false }).range(a, b) as unknown as Res<DealRow>),
    all<Pick<Profile, 'id' | 'name' | 'role' | 'avatar_url'>>((a, b) => db().from('profiles').select('id, name, role, avatar_url').eq('active', true).eq('division', 'bd')
      .in('role', ['lead', 'employee', 'intern']).order('name').range(a, b) as unknown as Res<Pick<Profile, 'id' | 'name' | 'role' | 'avatar_url'>>),
  ]);
  const ids = [...open, ...closed].map((d) => d.id);
  const touches = ids.length ? await all<TouchRow>((a, b) => db().from('bd_touches').select('id, deal_id, kind, body, created_at, author:profiles!bd_touches_author_id_fkey(name)')
    .in('deal_id', ids).order('created_at', { ascending: false }).range(a, b) as unknown as Res<TouchRow>) : [];
  const logOf = (id: number) => touches.filter((t) => t.deal_id === id).map((t) => ({ id: t.id, kind: t.kind, body: t.body, created_at: t.created_at, who: t.author?.name ?? 'Removed person' }));
  const won = closed.filter((d) => d.stage === 'won'), lost = closed.filter((d) => d.stage === 'lost');
  const wonMonth = won.filter((d) => d.closed_on! >= monthStart);
  return {
    deals: [...open, ...closed].map((d) => toDeal(d, logOf(d.id))),
    people,
    stats: {
      openValue: open.reduce((n, d) => n + (d.value ?? 0), 0), openCount: open.length,
      wonValue: wonMonth.reduce((n, d) => n + (d.value ?? 0), 0), wonCount: wonMonth.length,
      winRate: won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : null,
      due: open.filter((d) => d.follow_up_on && d.follow_up_on <= today).length,
    },
  };
}));
export type Pipeline = NonNullable<Awaited<ReturnType<typeof pipeline>>>;

/** Open deals whose follow-up is due within two days (or overdue), for these owners or everyone (null). */
export const followUps = cache(async (ownerIds: string[] | null, today: string): Promise<DealView[]> => {
  if (ownerIds && !ownerIds.length) return [];
  const rows = await soft(() => all<DealRow>((a, b) => {
    let q = dealsQuery().not('stage', 'in', '(won,lost)').lte('follow_up_on', addDays(today, 2));
    if (ownerIds) q = q.in('owner_id', ownerIds);
    return q.order('follow_up_on').order('id').range(a, b) as unknown as Res<DealRow>;
  }));
  return (rows ?? []).map((d) => toDeal(d));
});

/** The management row on the dashboards: the pipeline (null before its migration) and delivery across client projects. */
export const bizSummary = cache(async (today: string) => {
  const monthStart = today.slice(0, 8) + '01';
  type ModRow = { id: number; name: string; status: string; due_on: string | null; project: { id: number; name: string; archived: boolean } | null };
  const [deals, mods] = await Promise.all([
    soft(() => all<Pick<Deal, 'stage' | 'value' | 'follow_up_on' | 'closed_on'>>((a, b) => db().from('bd_deals').select('stage, value, follow_up_on, closed_on')
      .order('id').range(a, b) as unknown as Res<Pick<Deal, 'stage' | 'value' | 'follow_up_on' | 'closed_on'>>)),
    soft(() => all<ModRow>((a, b) => db().from('project_modules').select('id, name, status, due_on, project:projects(id, name, archived)')
      .neq('status', 'done').order('due_on', { nullsFirst: false }).range(a, b) as unknown as Res<ModRow>)),
  ]);
  const open = (deals ?? []).filter((d) => d.stage !== 'won' && d.stage !== 'lost');
  const wonMonth = (deals ?? []).filter((d) => d.stage === 'won' && d.closed_on! >= monthStart);
  const live = (mods ?? []).filter((m) => m.project && !m.project.archived);
  return {
    bd: deals && {
      openValue: open.reduce((n, d) => n + (d.value ?? 0), 0), openCount: open.length,
      wonValue: wonMonth.reduce((n, d) => n + (d.value ?? 0), 0), wonCount: wonMonth.length,
      overdue: open.filter((d) => d.follow_up_on && d.follow_up_on < today).length,
    },
    delivery: mods && {
      overdue: live.filter((m) => m.due_on && m.due_on < today).map((m) => ({ id: m.id, name: m.name, due_on: m.due_on!, project: { id: m.project!.id, name: m.project!.name } })),
      testing: live.filter((m) => m.status === 'testing').length,
      open: live.length,
    },
  };
});
export type BizSummary = Awaited<ReturnType<typeof bizSummary>>;


/* ---------------- the tech leads' day planner ---------------- */
// Until migration 20261216000000_day_planner.sql runs, the planner loader is null and the Team card is hidden.
const BLOCK_COLS = 'id, day, starts, ends, title, kind, project_id, note, done';
export type PlanProject = { id: number; name: string; kind: ProjectKind; modules: { id: number; name: string; status: ProjectModule['status']; progress: number; due_on: string | null }[] };
export const mondayOf = (d: string) => addDays(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));

/** One lead's working week, Monday to Saturday: its blocks, the lead's live projects with their unfinished modules (soonest due
 *  first), what's off that week (company holidays and WFH days, the lead's own approved leave) and the last planned week before it. */
export const planner = cache((leadId: string, mon: string) => ready(async () => {
  type Pick = { project: { id: number; name: string; kind: ProjectKind; archived: boolean } | null };
  const sat = addDays(mon, 5);
  const [blocks, picks, before, company, leave] = await Promise.all([
    all<PlanBlock>((a, b) => db().from('plan_blocks').select(BLOCK_COLS).eq('owner_id', leadId).gte('day', mon).lte('day', sat).order('day').order('starts').range(a, b) as unknown as Res<PlanBlock>),
    all<Pick>((a, b) => db().from('lead_projects').select('project:projects(id, name, kind, archived)').eq('lead_id', leadId).order('id').range(a, b) as unknown as Res<Pick>),
    all<{ day: string }>(() => db().from('plan_blocks').select('day').eq('owner_id', leadId).lt('day', mon).order('day', { ascending: false }).limit(1) as unknown as Res<{ day: string }>),
    holidaysIn(mon, sat), approvedLeave([leadId], mon, sat),
  ]);
  const live = picks.map((p) => p.project).filter((p): p is NonNullable<Pick['project']> => !!p && !p.archived);
  type Mod = { id: number; project_id: number; name: string; status: ProjectModule['status']; progress: number; due_on: string | null };
  const mods = live.length ? (await soft(() => all<Mod>((a, b) => db().from('project_modules').select('id, project_id, name, status, progress, due_on')
    .in('project_id', live.map((p) => p.id)).neq('status', 'done').order('id').range(a, b) as unknown as Res<Mod>))) ?? [] : [];
  const soon = (x: Mod, y: Mod) => (x.due_on ?? '9999').localeCompare(y.due_on ?? '9999') || x.id - y.id;
  const projects: PlanProject[] = live.map((p) => ({
    id: p.id, name: p.name, kind: p.kind,
    modules: mods.filter((m) => m.project_id === p.id).sort(soon).map(({ id, name, status, progress, due_on }) => ({ id, name, status, progress, due_on })),
  })).sort((x, y) => (x.modules[0]?.due_on ?? '9999').localeCompare(y.modules[0]?.due_on ?? '9999') || x.name.localeCompare(y.name));
  // what each day of the week is, if not an ordinary working day: the lead's own leave first, then the company's day
  const off: Record<string, { label: string; away: boolean }> = {};
  for (let i = 0; i < 6; i++) {
    const d = addDays(mon, i);
    const mine = leave.find((l) => l.starts_on <= d && l.ends_on >= d);
    const day = company.find((h) => h.day === d);
    if (mine) off[d] = { label: leaveShort(mine.kind), away: mine.kind === 'sick' || mine.kind === 'casual' };
    else if (day) off[d] = { label: day.kind === 'wfh' ? `WFH · ${day.name}` : day.name, away: day.kind !== 'wfh' };
  }
  return { blocks, projects, off, copyFrom: before[0] ? mondayOf(before[0].day) : null };
}));
export type Planner = NonNullable<Awaited<ReturnType<typeof planner>>>;

/** A lead's blocks for one day, for the Team page card. [] before the migration. */
export const dayBlocks = cache(async (leadId: string, day: string) =>
  (await soft(() => all<PlanBlock & { project: { name: string } | null }>((a, b) => db().from('plan_blocks').select(`${BLOCK_COLS}, project:projects(name)`)
    .eq('owner_id', leadId).eq('day', day).order('starts').range(a, b) as unknown as Res<PlanBlock & { project: { name: string } | null }>))) ?? []);
