import 'server-only';
import { adminClient } from './supabase';
import { addDays } from './format';
import type { Attendance, Division, Message, Profile, Task, Team } from './types';

const db = () => adminClient();
type Res<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Supabase caps a response at 1000 rows; page through so reports never silently truncate. */
async function all<T>(build: (from: number, to: number) => Res<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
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

export const profileById = (id: string) =>
  one<Profile>(db().from('profiles').select('id, username, name, role, division, team_id, active, avatar_url').eq('id', id).maybeSingle());
export const leadTeam = (leadId: string) => one<Team>(db().from('teams').select('id, name, division, lead_id').eq('lead_id', leadId).maybeSingle());
export const teamById = (id: number) => one<Team>(db().from('teams').select('id, name, division, lead_id').eq('id', id).maybeSingle());

export async function tasksFor(userIds: string[], from: string, to: string): Promise<Task[]> {
  if (!userIds.length) return [];
  const rows = await all<TaskRow>((a, b) =>
    db().from('tasks').select(TASK_COLS).in('user_id', userIds).gte('date', from).lte('date', to).order('id').range(a, b) as unknown as Res<TaskRow>);
  return rows.map(toTask);
}
export async function attendanceFor(userIds: string[] | null, from: string, to: string): Promise<Attendance[]> {
  if (userIds && !userIds.length) return [];
  return all<Attendance>((a, b) => {
    let q = db().from('attendance').select('id, user_id, date, punch_in, punch_out').gte('date', from).lte('date', to);
    if (userIds) q = q.in('user_id', userIds);
    return q.order('punch_in').range(a, b) as unknown as Res<Attendance>;
  });
}

/** Attendance row that is "current" for punching: today's, or an overnight one still open. */
export async function currentAttendance(userId: string, today: string): Promise<Attendance | null> {
  const rows = await attendanceFor([userId], addDays(today, -1), today);
  return rows.find((r) => r.date === today)
    ?? rows.find((r) => !r.punch_out && Date.now() - Date.parse(r.punch_in) < 16 * 36e5)
    ?? null;
}
export async function missedPunchOut(userId: string, today: string, currentId?: number) {
  const rows = await attendanceFor([userId], addDays(today, -7), addDays(today, -1));
  return rows.filter((r) => !r.punch_out && r.id !== currentId).at(-1)?.date ?? null;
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

/** The CEO's rating queue: active team leads' unrated tasks from the last two weeks, newest day first. */
export async function leadsToRate(today: string) {
  const leads = await all<{ id: string; name: string }>((a, b) =>
    db().from('profiles').select('id, name').eq('active', true).eq('role', 'lead').range(a, b) as unknown as Res<{ id: string; name: string }>);
  const name = new Map(leads.map((l) => [l.id, l.name]));
  const tasks = await tasksFor([...name.keys()], addDays(today, -13), today);
  return tasks.filter((t) => t.rating == null).sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id)
    .map((task) => ({ task, who: name.get(task.user_id) ?? '' }));
}

export async function teamMembers(teamId: number) {
  return all<Person>((a, b) => db().from('profiles').select('id, name, username, role, division, team_id, avatar_url')
    .eq('team_id', teamId).in('role', ['employee', 'intern']).eq('active', true).order('name').range(a, b) as unknown as Res<Person>);
}

/** Everything the CEO / super admin dashboard shows for one day, optionally for one division only. */
export async function companyOverview(date: string, division: Division | null = null) {
  const from30 = addDays(date, -29);
  const [everybody, everyTeam] = await Promise.all([activePeople(), allTeams()]);
  const [attAll, att14All, tasksAll] = await Promise.all([
    attendanceFor(null, date, date),
    attendanceFor(null, addDays(date, -13), date),
    tasksFor(everybody.map((p) => p.id), from30, date),
  ]);
  const mean = (rows: Task[]) => {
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
  const avg = (rows: Task[] = []) => {
    const r = rows.filter((t) => t.rating != null);
    return r.length ? r.reduce((s, t) => s + (t.rating as number), 0) / r.length : null;
  };
  const view = (p: Person) => ({
    ...p,
    attendance: att.get(p.id) ?? null,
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

  return {
    date,
    division,
    divisions,
    teams: teamViews,
    unassigned,
    everyone: [...teamViews.flatMap((t) => [...(t.lead ? [t.lead] : []), ...t.members]), ...unassigned],
    totals: {
      people: people.length,
      present: people.filter((p) => att.has(p.id)).length,
      working: people.filter((p) => att.has(p.id) && !att.get(p.id)!.punch_out).length,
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
  const [person, att, tasks] = await Promise.all([profileById(userId), attendanceFor([userId], from, today), tasksFor([userId], from, today)]);
  if (!person) return null;
  const team = person.role === 'lead' ? await leadTeam(person.id) : person.team_id ? await teamById(person.team_id) : null;
  const dates = [...new Set([...att.map((a) => a.date), ...tasks.map((t) => t.date)])].sort().reverse();
  const rated = tasks.filter((t) => t.rating != null);
  return {
    person, team,
    stats: {
      daysPresent: att.length,
      hours: att.reduce((s, a) => s + (a.punch_out ? (Date.parse(a.punch_out) - Date.parse(a.punch_in)) / 36e5 : 0), 0),
      tasks: tasks.length,
      rated: rated.length,
      avg: rated.length ? rated.reduce((s, t) => s + (t.rating as number), 0) / rated.length : null,
    },
    trend: dailyAverages(tasks, today, 14),
    days: dates.map((d) => ({ date: d, attendance: att.find((a) => a.date === d) ?? null, tasks: tasks.filter((t) => t.date === d) })),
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
export async function openMessages(userId: string): Promise<Message[]> {
  const { data, error } = await db().from('messages').select(MSG_COLS).eq('to_id', userId).is('done_at', null).order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data as unknown as MsgRow[]).map(toMsg);
}
/** Messages sent to one person, newest first: all of them for the CEO, only their own for a lead. */
export async function messagesTo(userId: string, fromId?: string): Promise<Message[]> {
  let q = db().from('messages').select(MSG_COLS).eq('to_id', userId);
  if (fromId) q = q.eq('from_id', fromId);
  const { data, error } = await q.order('created_at', { ascending: false }).limit(30);
  if (error) throw new Error(error.message);
  return (data as unknown as MsgRow[]).map(toMsg);
}
