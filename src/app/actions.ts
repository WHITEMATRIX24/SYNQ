'use server';
// Every exported function here is a public endpoint: each one re-checks who is calling and validates input.
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { adminClient, passwordCheckClient, userClient } from '@/lib/supabase';
import { getClient, getClock, getMe, homeFor } from '@/lib/session';
import { clientById, leadProjectProgress, leadTeam, profileById, teamById, workerProjectDesk } from '@/lib/data';
import { canAssignTeamTask } from '@/lib/project-permissions';
import { isPhase } from '@/lib/project-assignment';
import { notificationRecipients, taskProgressChanged } from '@/lib/team-progress';
import {
  BACKDATE, MILESTONES, PROJECT_KINDS, SPRINT_CAP, TRAINEE_KPIS, addDays, addedByHand, daysBetween, divisionShort, firstName, fmtDateShort, fmtSpan, fmtTime, inr, isDate,
  SHIFT_MAX, isBd, isBlockKind, isTechLead, minText, isDealStage, isDivision, isLeaveKind, isMemberRole, isModuleStatus, isTouchKind, dealStageLabel, isTime, isWorkerRole, kindLabel, leaveLabel, moduleLabel, plural, sprintAfter, sprintName, sprintOf, sprintRange, zonedIso,
} from '@/lib/format';
import { usernameToEmail } from '@/lib/env';
import type { ActionResult, ClientAccount, DayKind, Division, LeaveKind, Milestone, Profile, Project, ProjectKind, ProjectRequestStatus, RequestStatus, Role, SprintStatus, TraineeKpi } from '@/lib/types';

const ok = (message?: string): ActionResult => ({ ok: true, message });
const fail = (error: string): ActionResult => ({ ok: false, error });
const db = () => adminClient();
// Re-renders the page and drops every page the phone kept from earlier visits (next.config staleTimes), so no tab shows data from before this change.
const refresh = () => revalidatePath('/', 'layout');
const ASSIGNABLE: Role[] = ['admin', 'lead', 'employee', 'intern'];
const USERNAME = /^[a-z0-9._-]{3,32}$/;

async function audit(actor: Profile, action: string, detail: string) {
  await db().from('audit').insert({ actor_id: actor.id, action, detail });
}
/** A client did it: clients have no profile, so the entry names them in its detail (the log shows them as a client). */
async function auditClient(c: ClientAccount, action: `client.${string}`, detail: string) {
  await db().from('audit').insert({ actor_id: null, action, detail: `${c.name} (${c.company}) ${detail}` });
}

type NotificationTask = { name: string; status: string; progress: number; due_on?: string | null };
async function notifyProjectTask(actor: Profile, project: { id: number; name: string }, task: NotificationTask, summary: string, assignedOwnerId?: string | null) {
  if (isPhase(task.name)) return true;
  try {
    const { data, error } = await db().from('lead_projects').select('lead:profiles!lead_projects_lead_id_fkey(id, active, role)').eq('project_id', project.id);
    if (error) return false;
    const rows = data as unknown as { lead: { id: string; active: boolean; role: string } | null }[];
    const owner = assignedOwnerId ? await profileById(assignedOwnerId) : null;
    const recipients = notificationRecipients(actor.id, (rows ?? []).flatMap((r) => r.lead?.active && r.lead.role === 'lead' ? [r.lead.id] : []), owner?.active ? owner.id : null);
    if (!recipients.length) return true;
    const body = `${project.name}: ${actor.name} ${summary}\n${task.name}\n${moduleLabel(task.status as Parameters<typeof moduleLabel>[0])} · ${task.progress}%${task.due_on ? ` · Due ${task.due_on}` : ''}`.slice(0, 1000);
    const result = await db().from('messages').insert(recipients.map((to_id) => ({ to_id, from_id: actor.id, kind: 'note', body })));
    return !result.error;
  } catch { return false; }
}

async function notifyTeamPresence(actor: Profile, action: 'in' | 'out', at: string) {
  if (!actor.team_id || !['employee', 'intern'].includes(actor.role)) return true;
  try {
    const team = await teamById(actor.team_id);
    const lead = team?.lead_id ? await profileById(team.lead_id) : null;
    if (!lead?.active || lead.role !== 'lead') return true;
    const { error } = await db().from('messages').insert({ to_id: lead.id, from_id: actor.id, kind: 'note', body: `${actor.name} punched ${action} at ${at}. View My team for attendance and task progress.` });
    return !error;
  } catch { return false; }
}

const progressChecks = new Map<string, Promise<ActionResult>>();
/** An authenticated lead gets a pending/overdue digest while using the app; normal polls do not repeat it. */
export async function checkTeamProgressAlerts(): Promise<ActionResult> {
  const actor = await me('lead');
  if (!actor) return ok();
  const { today } = await getClock();
  const key = `${actor.id}:${today}`;
  const existing = progressChecks.get(key);
  if (existing) return existing;
  const check = (async () => {
    const prefix = `Team progress check ${today}:`;
    const { data, error } = await db().from('messages').select('id').eq('to_id', actor.id).is('from_id', null).like('body', `${prefix}%`).limit(1);
    if (error) return fail('Unable to check progress notifications.');
    if (data?.length) return ok();
    const progress = await leadProjectProgress(actor, today);
    if (!progress || !(progress.pending || progress.overdue || progress.held || progress.testing)) return ok();
    const body = `${prefix}\n${progress.percent}% complete · ${progress.completed}/${progress.total} tasks done.\n${progress.working} in progress, ${progress.pending} not started, ${progress.testing} testing, ${progress.held} on hold, ${progress.overdue} overdue.\nOpen My team → Team project progress to review assignments and deadlines.`;
    const result = await db().from('messages').insert({ to_id: actor.id, from_id: null, kind: 'note', body });
    return result.error ? fail('Unable to deliver the progress notification.') : ok();
  })();
  progressChecks.set(key, check);
  try { return await check; } finally { progressChecks.delete(key); }
}
async function isLeadOf(actor: Profile, target: Profile | null) {
  if (actor.role !== 'lead' || !target || !isMemberRole(target.role) || target.team_id == null) return false;
  return (await leadTeam(actor.id))?.id === target.team_id;
}
/** Who may rate and comment on someone's task: the super admin for anyone, the CEO for team leads, a lead for their own team's
 *  employees. Removing tasks stays with the super admin and leads (deleteTask never admits the CEO). Nobody grades themselves. */
async function canGrade(actor: Profile, target: Profile | null) {
  if (!target || target.role === 'superadmin' || target.id === actor.id) return false;
  if (actor.role === 'admin') return target.role === 'lead';
  return actor.role === 'superadmin' || isLeadOf(actor, target);
}
async function me(...roles: Role[]) {
  const m = await getMe();
  if (!m || (roles.length && !roles.includes(m.role))) return null;
  return m;
}
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/* ---------------- auth ---------------- */
export async function signIn(area: 'main' | 'admin' | 'intern' | 'client', _prev: unknown, form: FormData): Promise<ActionResult> {
  const username = str(form.get('username')).toLowerCase();
  const password = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
  if (!username || !password) return fail('Enter your username and password.');
  const sb = await userClient();
  const { data, error } = await sb.auth.signInWithPassword({ email: usernameToEmail(username), password });
  if (error || !data.user) return fail(error?.status === 429 ? 'Too many attempts. Try again in a few minutes.' : 'Incorrect username or password.');
  const profile = await profileById(data.user.id);
  // A sign-in is staff (a profile) or a client (a clients row, on the Client door), never both.
  const client = profile ? null : await clientById(data.user.id);
  if (client || area === 'client') {
    if (client?.active && area === 'client') redirect('/client');
    await sb.auth.signOut();
    if (client && !client.active) return fail('This account has been deactivated.');
    if (client) return fail('This is a client account: tap Client at the top to sign in.');
    if (profile?.active) return fail(profile.role === 'superadmin' ? 'Sign in at /admin.' : profile.role === 'intern' ? 'This is an intern account: tap Intern at the top to sign in.' : 'This is a team account: tap Team at the top to sign in.');
    return fail(profile ? 'This account has been deactivated.' : 'Incorrect username or password.');
  }
  // Each door lets in its own people: /admin the super admin, /intern interns, /login everyone else (clients: /login/client).
  const door = profile?.role === 'superadmin' ? 'admin' : profile?.role === 'intern' ? 'intern' : 'main';
  if (!profile || !profile.active || door !== area) {
    await sb.auth.signOut();
    if (profile?.active && door === 'intern') return fail('This is an intern account: tap Intern at the top to sign in.');
    if (profile?.active && area === 'intern' && door === 'main') return fail('This is a team account: tap Team at the top to sign in.');
    return fail(profile && !profile.active ? 'This account has been deactivated.' : 'Incorrect username or password.');
  }
  redirect(homeFor(profile.role));
}

export async function signOut() {
  const m = await getMe();
  const c = m ? null : await getClient();
  const sb = await userClient();
  await sb.auth.signOut();
  redirect(c ? '/login/client' : m?.role === 'superadmin' ? '/admin' : m?.role === 'intern' ? '/intern' : '/login'); // back to their own door
}

export async function changePassword(current: string, next: string): Promise<ActionResult> {
  const m = await me();
  const c = m ? null : await getClient(); // clients change their own password too
  const who = m ?? c;
  if (!who) return fail('Please sign in again.');
  if (typeof next !== 'string' || next.length < 8) return fail('New password must be at least 8 characters.');
  const check = await passwordCheckClient().auth.signInWithPassword({ email: usernameToEmail(who.username), password: String(current) });
  if (check.error) return fail('Your current password is incorrect.');
  const { error } = await db().auth.admin.updateUserById(who.id, { password: next });
  if (error) return fail(error.message);
  if (m) await audit(m, 'password.change', 'Changed own password');
  else if (c) await auditClient(c, 'client.password', 'changed their password');
  return ok('Password updated');
}

/* ---------------- punch ---------------- */
export async function punch(action: 'in' | 'out'): Promise<ActionResult> {
  if (action !== 'in' && action !== 'out') return fail('Unknown punch action.');
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('You do not have access to punch in.');
  const sb = await userClient();
  const { data, error } = await sb.rpc('punch', { p_action: action }); // the database stamps the time
  if (error) return fail(error.message);
  refresh();
  const { tz } = await getClock();
  const second = !!data.punch_in_2; // a team lead's second shift
  const at = action === 'in' ? (data.punch_in_2 ?? data.punch_in) : (data.punch_out_2 ?? data.punch_out);
  const t = new Date(at).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const notified = await notifyTeamPresence(m, action, t);
  const message = action === 'in' ? (second ? `Punched in again at ${t}.` : `Punched in at ${t}. Have a great day!`) : `Punched out at ${t}.`;
  return ok(message + (notified ? '' : ' Saved, but the lead notification could not be delivered.'));
}

/* ---------------- tasks ---------------- */
export async function addTask(userId: string, date: string, title: string): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('Please sign in again.');
  const { today } = await getClock();
  const target = await profileById(String(userId));
  const text = str(title);
  if (!target || !target.active) return fail('Person not found.');
  if (target.id !== m.id && !(await isLeadOf(m, target))) return fail('You can only add tasks for yourself or your team.');
  if (!isDate(date) || date > today) return fail('Pick a valid date that is not in the future.');
  if (isMemberRole(m.role) && date !== today) return fail('You can only add tasks for today.');
  if (!text || text.length > 5000) return fail('A task must be between 1 and 5000 characters.');
  const { count } = await db().from('tasks').select('id', { count: 'exact', head: true }).eq('user_id', target.id).eq('date', date);
  if (count) return fail('Only one task per day. Delete the one already there to post a new one.');
  const { error } = await db().from('tasks').insert({ user_id: target.id, date, title: text, created_by: m.id });
  if (error) return fail(error.code === '23505' ? 'Only one task per day.' : error.message); // the database's one-per-day rule
  refresh();
  return ok();
}

async function loadTask(id: number) {
  const { data } = await db().from('tasks').select('*').eq('id', Number(id)).maybeSingle();
  return data as { id: number; user_id: string; date: string; title: string; created_by: string | null; rating: number | null; feedback: string | null } | null;
}

export async function rateTask(id: number, rating: number | null): Promise<ActionResult> {
  const m = await me('lead', 'admin', 'superadmin');
  const t = await loadTask(id);
  if (!m || !t) return fail('Task not found.');
  const target = await profileById(t.user_id);
  if (!(await canGrade(m, target))) return fail(target?.role === 'lead' ? 'Only the CEO or the super admin can rate a team lead.' : 'Only their team lead or the super admin can rate this task.');
  if (rating !== null && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) return fail('Rating must be 1 to 5 stars.');
  const { error } = await db().from('tasks').update({ rating, rated_by: m.id, rated_at: new Date().toISOString() }).eq('id', t.id);
  if (error) return fail(error.message);
  if (rating !== t.rating) await audit(m, 'task.rate', `${target!.name} · "${t.title.slice(0, 80)}" (${t.date}): ${t.rating ?? '–'} → ${rating ?? '–'} stars`);
  refresh();
  return ok();
}

export async function noteTask(id: number, feedback: string): Promise<ActionResult> {
  const m = await me('lead', 'admin', 'superadmin');
  const t = await loadTask(id);
  if (!m || !t) return fail('Task not found.');
  if (!(await canGrade(m, await profileById(t.user_id)))) return fail('You can’t add notes to this task.');
  const text = str(feedback);
  if (text.length > 1000) return fail('Keep the note under 1000 characters.');
  const { error } = await db().from('tasks').update({ feedback: text || null, rated_by: m.id }).eq('id', t.id);
  if (error) return fail(error.message);
  refresh();
  return ok('Note saved');
}

export async function deleteTask(id: number): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern', 'superadmin');
  const t = await loadTask(id);
  if (!m || !t) return fail('Task not found.');
  const { today } = await getClock();
  const target = await profileById(t.user_id);
  const own = t.user_id === m.id && t.created_by === m.id && t.rating == null && (m.role === 'lead' || t.date === today);
  if (!own && !(await canGrade(m, target))) return fail('You cannot delete this task.');
  const { error } = await db().from('tasks').delete().eq('id', t.id);
  if (error) return fail(error.message);
  if (t.rating != null) await audit(m, 'task.delete', `${target?.name} · rated task "${t.title.slice(0, 80)}" (${t.date}) deleted`);
  refresh();
  return ok('Task removed');
}

/* ---------------- profile pictures ---------------- */
// Anyone can change their own picture; the super admin can change anyone's. The browser resizes the
// image to a small square first, so uploads are tiny; the server still checks type and size.
const AVATAR_TYPES: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };
async function avatarTarget(userId: string) {
  const m = await me();
  if (!m) return { error: 'Please sign in again.' } as const;
  const target = userId === m.id ? m : m.role === 'superadmin' ? await profileById(String(userId)) : null;
  if (!target) return { error: 'You can only change your own picture.' } as const;
  return { m, target } as const;
}

export async function setAvatar(userId: string, form: FormData): Promise<ActionResult> {
  const t = await avatarTarget(userId);
  if ('error' in t) return fail(t.error!);
  const file = form.get('file');
  if (!(file instanceof Blob) || !AVATAR_TYPES[file.type]) return fail('Choose a JPG, PNG or WebP image.');
  if (file.size > 1024 * 1024) return fail('That image is too large (max 1 MB after resizing).');
  const path = `${t.target.id}.${AVATAR_TYPES[file.type]}`;
  const store = db().storage.from('avatars');
  const up = await store.upload(path, file, { upsert: true, contentType: file.type, cacheControl: '31536000' });
  if (up.error) return fail(up.error.message.includes('Bucket not found') ? 'Picture storage is not set up yet. Run the latest database migration.' : up.error.message);
  const url = `${store.getPublicUrl(path).data.publicUrl}?v=${Date.now()}`; // new URL each time, so caches show the new picture
  const { error } = await db().from('profiles').update({ avatar_url: url }).eq('id', t.target.id);
  if (error) return fail(error.message);
  if (t.target.id !== t.m.id) await audit(t.m, 'user.avatar', `Changed ${t.target.name}'s profile picture`);
  refresh();
  return ok('Profile picture updated');
}

export async function removeAvatar(userId: string): Promise<ActionResult> {
  const t = await avatarTarget(userId);
  if ('error' in t) return fail(t.error!);
  await db().storage.from('avatars').remove(Object.values(AVATAR_TYPES).map((ext) => `${t.target.id}.${ext}`));
  const { error } = await db().from('profiles').update({ avatar_url: null }).eq('id', t.target.id);
  if (error) return fail(error.message);
  refresh();
  return ok('Profile picture removed');
}

/* ---------------- CEO feedback ---------------- */
// The CEO (admin) and the super admin can react to anyone's work and send them to-dos and notes.
const isWorker = (p: Profile | null): p is Profile => !!p && p.active && isWorkerRole(p.role);

export async function reactTask(id: number, reaction: 1 | -1 | null): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO can react to tasks.');
  if (reaction !== null && reaction !== 1 && reaction !== -1) return fail('Unknown reaction.');
  const t = await loadTask(id);
  const target = t ? await profileById(t.user_id) : null;
  if (!t || !target || !isWorkerRole(target.role)) return fail('Task not found.');
  const { error } = await db().from('tasks')
    .update({ ceo_reaction: reaction, ceo_reacted_by: reaction ? m.id : null, ceo_reacted_at: reaction ? new Date().toISOString() : null }).eq('id', t.id);
  if (error) return fail(error.message);
  await audit(m, 'task.react', `${target.name} · "${t.title.slice(0, 80)}" (${t.date}): ${reaction === 1 ? 'liked' : reaction === -1 ? 'disliked' : 'reaction removed'}`);
  refresh();
  return ok();
}

export async function sendMessage(toId: string, kind: 'todo' | 'note', body: string): Promise<ActionResult> {
  const m = await me('admin', 'superadmin', 'lead');
  if (!m) return fail('Only the CEO or a team lead can send messages.');
  if (kind !== 'todo' && kind !== 'note') return fail('Pick To-do or Note.');
  const text = str(body);
  if (!text || text.length > 1000) return fail('Write a message of up to 1000 characters.');
  const target = await profileById(String(toId));
  if (!isWorker(target)) return fail('You can message active team leads, employees and interns.');
  if (m.role === 'lead' && !(await isLeadOf(m, target))) return fail('Leads can message their own team members only.');
  const { error } = await db().from('messages').insert({ to_id: target.id, from_id: m.id, kind, body: text });
  if (error) return fail(error.message);
  await audit(m, 'message.send', `${kind === 'todo' ? 'To-do' : 'Note'} to ${target.name}: "${text.slice(0, 80)}"`);
  refresh();
  return ok(`Sent to ${target.name.split(' ')[0]}`);
}

/** A lead → every active member of their team at once (stand-up notes, a deadline for everyone). */
export async function sendTeamMessage(kind: 'todo' | 'note', body: string): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads can message a whole team.');
  if (kind !== 'todo' && kind !== 'note') return fail('Pick To-do or Note.');
  const text = str(body);
  if (!text || text.length > 1000) return fail('Write a message of up to 1000 characters.');
  const team = await leadTeam(m.id);
  if (!team) return fail('You do not have a team yet.');
  const { data: members, error: e1 } = await db().from('profiles').select('id').eq('team_id', team.id).eq('active', true).in('role', ['employee', 'intern']);
  if (e1) return fail(e1.message);
  if (!members?.length) return fail('Your team has no active members yet.');
  const { error } = await db().from('messages').insert(members.map((x: { id: string }) => ({ to_id: x.id, from_id: m.id, kind, body: text })));
  if (error) return fail(error.message);
  await audit(m, 'message.team', `${kind === 'todo' ? 'To-do' : 'Note'} to ${team.name} (${members.length}): "${text.slice(0, 80)}"`);
  refresh();
  return ok(`Sent to ${members.length} ${members.length === 1 ? 'person' : 'people'} in ${team.name}`);
}

/** Recipient side. Only the person a message was sent to can mark it seen or done. */
export async function markMessages(ids: number[], done: boolean): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('Please sign in again.');
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isInteger).slice(0, 50);
  if (!list.length) return ok();
  const now = new Date().toISOString();
  const seen = await db().from('messages').update({ read_at: now }).in('id', list).eq('to_id', m.id).is('read_at', null);
  if (seen.error) return fail(seen.error.message);
  if (done) {
    const { error } = await db().from('messages').update({ done_at: now }).in('id', list).eq('to_id', m.id).is('done_at', null);
    if (error) return fail(error.message);
    refresh();
  }
  return ok();
}

/** The sender (or super admin) can take back a message sent by mistake. */
export async function withdrawMessage(id: number): Promise<ActionResult> {
  const m = await me('admin', 'superadmin', 'lead');
  if (!m) return fail('Not allowed.');
  let q = db().from('messages').delete().eq('id', Number(id));
  if (m.role !== 'superadmin') q = q.eq('from_id', m.id);
  const { data, error } = await q.select('id');
  if (error) return fail(error.message);
  if (!data?.length) return fail('You can only withdraw messages you sent.');
  refresh();
  return ok('Message withdrawn');
}

/* ---------------- super admin ---------------- */
export async function createPerson(input: { name: string; username: string; role: Role; division: Division | null; teamId: number | null; password: string }): Promise<ActionResult> {
  const m = await me('superadmin');
  if (!m) return fail('Only the super admin can add people.');
  const name = str(input.name), username = str(input.username).toLowerCase();
  const teamId = input.teamId ? Number(input.teamId) : null;
  if (!name || name.length > 80) return fail('Enter a name (up to 80 characters).');
  if (!USERNAME.test(username)) return fail('Username must be 3–32 lowercase letters, numbers, dots, dashes or underscores.');
  if (!ASSIGNABLE.includes(input.role)) return fail('Pick a role.');
  if (typeof input.password !== 'string' || input.password.length < 8) return fail('Password must be at least 8 characters.');
  const needsDivision = isWorkerRole(input.role);
  if (needsDivision && !isDivision(input.division)) return fail('Choose Tech or Business Development.');
  const division = needsDivision ? input.division : null;
  if (teamId) {
    const team = await teamById(teamId);
    if (!isMemberRole(input.role) || !team) return fail('Only employees and interns can be placed in a team.');
    if (team.division !== division) return fail(`${team.name} is a ${divisionShort(team.division)} team. Pick a team in the same division.`);
  }
  const { data: taken } = await db().from('profiles').select('id').eq('username', username).maybeSingle();
  if (taken) return fail('That username is already taken.');

  const created = await db().auth.admin.createUser({ email: usernameToEmail(username), password: input.password, email_confirm: true, user_metadata: { name } });
  if (created.error || !created.data.user) return fail(created.error?.message ?? 'Could not create the account.');
  const { error } = await db().from('profiles').insert({ id: created.data.user.id, username, name, role: input.role, division, team_id: teamId });
  if (error) {
    await db().auth.admin.deleteUser(created.data.user.id); // don't leave a login without a profile
    return fail(error.message);
  }
  await audit(m, 'user.create', `${name} (@${username}) as ${division ? divisionShort(division) + ' ' : ''}${input.role}`);
  refresh();
  return ok(`${name} added`);
}

export async function updatePerson(id: string, patch: { name?: string; role?: Role; division?: Division; teamId?: number | null; active?: boolean; password?: string }): Promise<ActionResult> {
  const m = await me('superadmin');
  if (!m) return fail('Only the super admin can change people.');
  const u = await profileById(String(id));
  if (!u || u.role === 'superadmin') return fail('Person not found.');
  const changes: string[] = [];
  const row: Partial<Profile> = {};

  if (patch.name !== undefined) {
    const name = str(patch.name);
    if (!name || name.length > 80) return fail('Enter a name (up to 80 characters).');
    row.name = name; changes.push(`name → ${name}`);
  }
  let role: Role = u.role;
  if (patch.role !== undefined && patch.role !== u.role) {
    if (!ASSIGNABLE.includes(patch.role)) return fail('Pick a valid role.');
    role = patch.role; row.role = role; changes.push(`role ${u.role} → ${role}`);
    if (!isMemberRole(role)) row.team_id = null;
  }
  let division: Division | null = u.division;
  if (role === 'admin') division = null;
  else if (patch.division !== undefined) {
    if (!isDivision(patch.division)) return fail('Choose Tech or Business Development.');
    division = patch.division;
  }
  if (role !== 'admin' && !division) return fail('Choose Tech or Business Development for this person.');
  if (division !== u.division) {
    row.division = division; changes.push(`division → ${division ? divisionShort(division) : 'none'}`);
    if (u.team_id && patch.teamId === undefined) row.team_id = null; // their old team is in the other division
  }
  if (patch.teamId !== undefined) {
    const teamId = patch.teamId ? Number(patch.teamId) : null;
    const team = teamId ? await teamById(teamId) : null;
    if (teamId && (!isMemberRole(role) || !team)) return fail('Only employees and interns can be placed in a team.');
    if (team && team.division !== division) return fail(`${team.name} is a ${divisionShort(team.division)} team. Pick a team in the same division.`);
    if (teamId !== u.team_id) { row.team_id = teamId; changes.push(`team → ${team ? team.name : 'none'}`); }
  }
  if (patch.password !== undefined && (typeof patch.password !== 'string' || patch.password.length < 8)) return fail('Password must be at least 8 characters.');

  if (patch.password !== undefined) {
    const { error } = await db().auth.admin.updateUserById(u.id, { password: patch.password });
    if (error) return fail(error.message);
    changes.push('password reset');
  }
  if (patch.active !== undefined && patch.active !== u.active) {
    // a ban blocks sign-in and token refresh at the auth layer; active=false hides them everywhere in the app
    const { error } = await db().auth.admin.updateUserById(u.id, { ban_duration: patch.active ? 'none' : '876000h' });
    if (error) return fail(error.message);
    row.active = patch.active; changes.push(patch.active ? 'reactivated' : 'deactivated');
  }
  if ((u.role === 'lead' && (role !== 'lead' || division !== u.division)) || patch.active === false) {
    await db().from('teams').update({ lead_id: null }).eq('lead_id', u.id);
  }
  if (Object.keys(row).length) {
    const { error } = await db().from('profiles').update(row).eq('id', u.id);
    if (error) return fail(error.message);
  }
  if (changes.length) await audit(m, 'user.update', `${u.name} (@${u.username}): ${changes.join(', ')}`);
  refresh();
  return ok();
}

/** Removes someone for good: their sign-in, profile, attendance, tasks, leave and messages (the tables cascade). Super admin
 *  only, never the super admin, and only someone already deactivated, confirmed by typing their username. */
export async function removePerson(id: string, confirmUsername: string): Promise<ActionResult> {
  const m = await me('superadmin');
  if (!m) return fail('Only the super admin can remove people.');
  const u = await profileById(String(id));
  if (!u || u.role === 'superadmin' || u.id === m.id) return fail('Person not found.');
  if (u.active) return fail(`Deactivate ${u.name} first, then remove them.`);
  if (str(confirmUsername).toLowerCase() !== u.username) return fail(`Type ${u.username} to confirm.`);
  // the audit entry first, so the log keeps who was removed even though their profile goes
  await audit(m, 'user.remove', `Removed ${u.name} (@${u.username}) and all their records`);
  await db().storage.from('avatars').remove(Object.values(AVATAR_TYPES).map((ext) => `${u.id}.${ext}`));
  const { error } = await db().auth.admin.deleteUser(u.id);
  if (error) return fail(error.message);
  refresh();
  return ok(`${u.name} was removed`);
}

async function setLead(teamId: number, leadId: string | null) {
  if (leadId) {
    const lead = await profileById(leadId);
    if (!lead || lead.role !== 'lead' || !lead.active) return 'Pick an active team lead.';
    const team = await teamById(teamId);
    if (team && lead.division !== team.division) return `${lead.name} is a ${divisionShort(lead.division!)} lead; ${team.name} is a ${divisionShort(team.division)} team.`;
    await db().from('teams').update({ lead_id: null }).eq('lead_id', leadId).neq('id', teamId); // a lead runs one team
  }
  const { error } = await db().from('teams').update({ lead_id: leadId }).eq('id', teamId);
  return error?.message ?? null;
}
const teamNameTaken = async (name: string, exceptId?: number) => {
  const { data } = await db().from('teams').select('id, name');
  return (data ?? []).some((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== exceptId);
};

export async function createTeam(name: string, division: Division, leadId: string | null): Promise<ActionResult> {
  const m = await me('superadmin');
  if (!m) return fail('Only the super admin can create teams.');
  const n = str(name);
  if (!n || n.length > 60) return fail('Enter a team name (up to 60 characters).');
  if (!isDivision(division)) return fail('Choose Tech or Business Development.');
  if (await teamNameTaken(n)) return fail('A team with that name already exists.');
  const { data, error } = await db().from('teams').insert({ name: n, division }).select('id').single();
  if (error) return fail(error.message);
  if (leadId) {
    const err = await setLead(data.id, leadId);
    if (err) { refresh(); return fail(`${n} was created, but its lead wasn't set: ${err}`); }
  }
  await audit(m, 'team.create', `${n} (${divisionShort(division)})`);
  refresh();
  return ok(`${n} created`);
}

export async function updateTeam(id: number, patch: { name?: string; leadId?: string | null }): Promise<ActionResult> {
  const m = await me('superadmin');
  const t = await teamById(Number(id));
  if (!m || !t) return fail('Team not found.');
  if (patch.name !== undefined) {
    const n = str(patch.name);
    if (!n || n.length > 60) return fail('Enter a team name (up to 60 characters).');
    if (await teamNameTaken(n, t.id)) return fail('A team with that name already exists.');
    const { error } = await db().from('teams').update({ name: n }).eq('id', t.id);
    if (error) return fail(error.message);
    await audit(m, 'team.rename', `${t.name} → ${n}`);
  }
  if (patch.leadId !== undefined) {
    const err = await setLead(t.id, patch.leadId || null);
    if (err) return fail(err);
    await audit(m, 'team.lead', `${t.name}: lead → ${patch.leadId ? (await profileById(patch.leadId))?.name : 'none'}`);
  }
  refresh();
  return ok();
}

export async function deleteTeam(id: number): Promise<ActionResult> {
  const m = await me('superadmin');
  const t = await teamById(Number(id));
  if (!m || !t) return fail('Team not found.');
  const { error } = await db().from('teams').delete().eq('id', t.id); // members fall back to "no team"
  if (error) return fail(error.message);
  await audit(m, 'team.delete', t.name);
  refresh();
  return ok(`${t.name} deleted`);
}

/* ---------------- incentive sprints ---------------- */
// A lead keeps one claim per sprint and edits it until they submit; the CEO or the super admin then approves an amount or
// returns it with a note. The claim form caps a sprint at ₹5,000 and a month at ₹15,000; every month has exactly three
// sprints, so the per-sprint cap enforces the monthly one too.
type DbErr = { message: string; code?: string };
const dbText = (e: DbErr) => (e.code === 'PGRST205' || e.code === '42P01' ? 'Incentive sprints are not set up yet. Run the latest database migration.' : e.message);
const LOCKED: Partial<Record<SprintStatus, string>> = {
  submitted: 'This claim is submitted. Withdraw it to make changes.',
  approved: 'This claim is approved, so it can no longer change.',
};
type OwnSprint = { id: number; starts_on: string; ends_on: string; status: SprintStatus; trainee_kpi: TraineeKpi | null; extras: string | null };
type TargetSprint = { lead_id: string; starts_on: string; ends_on: string; status: SprintStatus };

/** The lead's own claim for the sprint starting on `start`, or why it can't change. `create` makes it on first write. */
async function ownSprint(m: Profile, start: string, create: boolean): Promise<OwnSprint | string> {
  if (!isDate(start) || sprintOf(start).start !== start) return 'Pick a valid sprint.';
  const { today } = await getClock();
  if (start > sprintAfter(sprintOf(today).start)) return 'You can plan this sprint and the next one.';
  const cols = 'id, starts_on, ends_on, status, trainee_kpi, extras';
  const find = () => db().from('sprints').select(cols).eq('lead_id', m.id).eq('starts_on', start).maybeSingle();
  let r = await find();
  if (!r.error && !r.data && create) {
    const made = await db().from('sprints').insert({ lead_id: m.id, starts_on: start, ends_on: sprintOf(start).end }).select(cols).single();
    r = made.error?.code === '23505' ? await find() : made; // another tab created it a moment earlier
  }
  if (r.error) return dbText(r.error);
  const s = r.data as OwnSprint | null;
  if (!s) return 'Add a target to this sprint first.';
  return LOCKED[s.status] ?? s;
}

/** Targets are set against a project the lead picked and that is still active. Returns why not, or null. */
async function checkMyProject(m: Profile, projectId: number) {
  if (!Number.isInteger(projectId)) return 'Pick one of your projects.';
  const [pick, p] = await Promise.all([
    db().from('lead_projects').select('id').eq('lead_id', m.id).eq('project_id', projectId).maybeSingle(),
    db().from('projects').select('archived').eq('id', projectId).maybeSingle(),
  ]);
  const e = pick.error ?? p.error;
  if (e) return dbText(e);
  return pick.data && p.data && !p.data.archived ? null : 'Pick one of your active projects.';
}

async function ownTarget(m: Profile, id: number): Promise<{ id: number; project_id: number; sprint: TargetSprint } | string> {
  const { data, error } = await db().from('sprint_targets').select('id, project_id, sprint:sprints(lead_id, starts_on, ends_on, status)').eq('id', Number(id)).maybeSingle();
  if (error) return dbText(error);
  const t = data as unknown as { id: number; project_id: number; sprint: TargetSprint | null } | null;
  if (!t?.sprint || t.sprint.lead_id !== m.id) return 'Target not found.';
  return LOCKED[t.sprint.status] ?? { ...t, sprint: t.sprint };
}

export async function createProject(input: { name: string; kind: ProjectKind; client?: string }): Promise<ActionResult> {
  const m = await me('lead', 'admin', 'superadmin');
  if (!m) return fail('Only team leads, the CEO and the super admin can add projects.');
  const name = str(input?.name), client = str(input?.client), kind = input?.kind;
  if (!name || name.length > 80) return fail('Enter a project name (up to 80 characters).');
  if (!PROJECT_KINDS.includes(kind)) return fail('Choose client project, internal project or internal tool.');
  if (client.length > 80) return fail('Keep the client name under 80 characters.');
  const { data, error } = await db().from('projects').insert({ name, kind, client: kind === 'client' && client ? client : null, created_by: m.id }).select('id').single();
  if (error) return fail(error.code === '23505' ? 'A project with that name already exists. Pick it from the list.' : dbText(error));
  if (m.role === 'lead') { // whoever adds a project is working on it
    const { error: e2 } = await db().from('lead_projects').insert({ lead_id: m.id, project_id: data.id });
    if (e2) { refresh(); return fail(dbText(e2)); }
  }
  await audit(m, 'project.create', `${name} · ${kindLabel(kind)}${kind === 'client' && client ? ` for ${client}` : ''}`);
  refresh();
  return ok(`${name} added`);
}

/** The CEO and the super admin keep the project list tidy: rename, re-classify, or archive what is finished. */
export async function updateProject(id: number, patch: { name?: string; kind?: ProjectKind; client?: string | null; archived?: boolean }): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can change projects.');
  const { data, error: e } = await db().from('projects').select('id, name, kind, client, archived').eq('id', Number(id)).maybeSingle();
  if (e) return fail(dbText(e));
  const p = data as Project | null;
  if (!p) return fail('Project not found.');
  const row: Partial<Project> = {};
  const changes: string[] = [];
  if (patch.name !== undefined) {
    const name = str(patch.name);
    if (!name || name.length > 80) return fail('Enter a project name (up to 80 characters).');
    if (name !== p.name) { row.name = name; changes.push(`renamed to ${name}`); }
  }
  if (patch.kind !== undefined && patch.kind !== p.kind) {
    if (!PROJECT_KINDS.includes(patch.kind)) return fail('Choose client project, internal project or internal tool.');
    row.kind = patch.kind; changes.push(`now ${kindLabel(patch.kind).toLowerCase()}`);
  }
  const kind = row.kind ?? p.kind;
  const client = kind === 'client' ? str(patch.client === undefined ? p.client : patch.client) || null : null;
  if (client && client.length > 80) return fail('Keep the client name under 80 characters.');
  if (client !== p.client) { row.client = client; changes.push(client ? `client ${client}` : 'client removed'); }
  if (patch.archived !== undefined && !!patch.archived !== p.archived) { row.archived = !!patch.archived; changes.push(row.archived ? 'archived' : 'restored'); }
  if (!changes.length) return ok();
  const { error } = await db().from('projects').update(row).eq('id', p.id);
  if (error) return fail(error.code === '23505' ? 'A project with that name already exists.' : dbText(error));
  await audit(m, 'project.update', `${p.name}: ${changes.join(', ')}`);
  refresh();
  return ok(row.archived === true ? `${p.name} archived` : row.archived === false ? `${p.name} restored` : 'Project saved');
}

/** A lead says which projects they work on: their sprint targets are set against these. */
export async function pickProject(projectId: number, on: boolean): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads pick projects.');
  const id = Number(projectId);
  if (on) {
    const { data, error: e } = await db().from('projects').select('archived').eq('id', id).maybeSingle();
    if (e) return fail(dbText(e));
    if (!data || data.archived) return fail('Project not found.');
    const { error } = await db().from('lead_projects').upsert({ lead_id: m.id, project_id: id }, { onConflict: 'lead_id,project_id', ignoreDuplicates: true });
    if (error) return fail(dbText(error));
  } else {
    const { error } = await db().from('lead_projects').delete().eq('lead_id', m.id).eq('project_id', id);
    if (error) return fail(dbText(error));
  }
  refresh();
  return ok();
}

export async function addTarget(start: string, input: { projectId: number; milestone: Milestone; title: string }): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads have incentive sprints.');
  const title = str(input?.title), projectId = Number(input?.projectId);
  if (!title || title.length > 300) return fail('Describe the target in up to 300 characters.');
  if (!MILESTONES.includes(input?.milestone)) return fail('Choose a milestone.');
  const bad = await checkMyProject(m, projectId);
  if (bad) return fail(bad);
  const s = await ownSprint(m, String(start), true);
  if (typeof s === 'string') return fail(s);
  const { error } = await db().from('sprint_targets').insert({ sprint_id: s.id, project_id: projectId, milestone: input.milestone, title });
  if (error) return fail(dbText(error));
  refresh();
  return ok();
}

/** Edit a target, tick it off (doneOn = its completion date, inside the sprint and not in the future) or untick it (null). */
export async function updateTarget(id: number, patch: { projectId?: number; milestone?: Milestone; title?: string; doneOn?: string | null; evidence?: string }): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads have incentive sprints.');
  const t = await ownTarget(m, id);
  if (typeof t === 'string') return fail(t);
  const row: Record<string, string | number | null> = {};
  if (patch.title !== undefined) {
    const title = str(patch.title);
    if (!title || title.length > 300) return fail('Describe the target in up to 300 characters.');
    row.title = title;
  }
  if (patch.milestone !== undefined) {
    if (!MILESTONES.includes(patch.milestone)) return fail('Choose a milestone.');
    row.milestone = patch.milestone;
  }
  if (patch.projectId !== undefined && Number(patch.projectId) !== t.project_id) {
    const bad = await checkMyProject(m, Number(patch.projectId));
    if (bad) return fail(bad);
    row.project_id = Number(patch.projectId);
  }
  if (patch.evidence !== undefined) {
    const evidence = str(patch.evidence);
    if (evidence.length > 500) return fail('Keep the evidence under 500 characters.');
    row.evidence = evidence || null;
  }
  if (patch.doneOn !== undefined) {
    if (patch.doneOn !== null) {
      const { today } = await getClock();
      const from = t.sprint.starts_on, to = t.sprint.ends_on < today ? t.sprint.ends_on : today;
      if (to < from) return fail(`This sprint starts on ${fmtDateShort(from)}.`);
      if (!isDate(patch.doneOn) || patch.doneOn < from || patch.doneOn > to) return fail(`Pick a completion date from ${fmtDateShort(from)} to ${fmtDateShort(to)}.`);
    }
    row.done_on = patch.doneOn;
  }
  if (!Object.keys(row).length) return ok();
  const { error } = await db().from('sprint_targets').update(row).eq('id', t.id);
  if (error) return fail(dbText(error));
  refresh();
  return ok();
}

export async function deleteTarget(id: number): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads have incentive sprints.');
  const t = await ownTarget(m, id);
  if (typeof t === 'string') return fail(t);
  const { error } = await db().from('sprint_targets').delete().eq('id', t.id);
  if (error) return fail(dbText(error));
  refresh();
  return ok('Target removed');
}

/** The claim's own answers: the trainee KPI, additional team achievements, and blockers or approved exceptions. */
export async function saveSprint(start: string, input: { trainee: TraineeKpi | null; extras: string; notes: string }): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads have incentive sprints.');
  const trainee = input?.trainee ?? null;
  if (trainee !== null && !TRAINEE_KPIS.includes(trainee)) return fail('Answer the trainee question.');
  const extras = str(input?.extras), notes = str(input?.notes);
  if (extras.length > 2000 || notes.length > 2000) return fail('Keep each answer under 2000 characters.');
  const s = await ownSprint(m, String(start), true);
  if (typeof s === 'string') return fail(s);
  const { error } = await db().from('sprints').update({ trainee_kpi: trainee, extras: extras || null, notes: notes || null }).eq('id', s.id);
  if (error) return fail(dbText(error));
  refresh();
  return ok('Saved');
}

export async function submitSprint(start: string): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads have incentive sprints.');
  const s = await ownSprint(m, String(start), false);
  if (typeof s === 'string') return fail(s);
  const { today } = await getClock();
  if (today < s.ends_on) return fail(`You can submit from ${fmtDateShort(s.ends_on)}, the sprint’s last day.`);
  if (!s.trainee_kpi) return fail('Answer the trainee question and save before you submit.');
  const { data: ts, error: e } = await db().from('sprint_targets').select('done_on').eq('sprint_id', s.id);
  if (e) return fail(dbText(e));
  const all = (ts ?? []) as { done_on: string | null }[];
  const done = all.filter((t) => t.done_on).length;
  if (!done && !s.extras) return fail('Mark a target done, or describe your team’s achievements, before you submit.');
  const { data, error } = await db().from('sprints').update({ status: 'submitted', submitted_at: new Date().toISOString() })
    .eq('id', s.id).in('status', ['open', 'returned']).select('id');
  if (error) return fail(dbText(error));
  if (!data?.length) return fail('This claim just changed. Reload the page and try again.');
  await audit(m, 'sprint.submit', `${sprintName(s.starts_on)}, ${sprintRange(s.starts_on)}: ${done} of ${all.length} targets done`);
  refresh();
  return ok('Claim submitted for review');
}

/** Take a submitted claim back to edit it, until it is reviewed. */
export async function withdrawSprint(start: string): Promise<ActionResult> {
  const m = await me('lead');
  if (!m) return fail('Only team leads have incentive sprints.');
  const { data, error } = await db().from('sprints').update({ status: 'open', submitted_at: null })
    .eq('lead_id', m.id).eq('starts_on', String(start)).eq('status', 'submitted').select('starts_on');
  if (error) return fail(dbText(error));
  if (!data?.length) return fail('Only a submitted claim that hasn’t been reviewed can be withdrawn.');
  await audit(m, 'sprint.withdraw', `${sprintName(data[0].starts_on)}, ${sprintRange(data[0].starts_on)}`);
  refresh();
  return ok('Claim withdrawn. You can edit it again.');
}

/** The CEO or the super admin: approve an amount (up to the ₹5,000 cap) or return the claim with a note. An approved
 *  claim can be reviewed again to correct it. */
export async function reviewSprint(id: number, decision: 'approve' | 'return', amount: number | null, note: string): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can review claims.');
  const { data, error: e } = await db().from('sprints').select('id, starts_on, status, lead:profiles!sprints_lead_id_fkey(name)').eq('id', Number(id)).maybeSingle();
  if (e) return fail(dbText(e));
  const s = data as unknown as { id: number; starts_on: string; status: SprintStatus; lead: { name: string } | null } | null;
  if (!s) return fail('Claim not found.');
  if (s.status !== 'submitted' && s.status !== 'approved') return fail('This claim is not waiting for a review.');
  const text = str(note);
  if (text.length > 1000) return fail('Keep the note under 1000 characters.');
  let row: { status: SprintStatus; amount: number | null; review_note: string | null };
  if (decision === 'approve') {
    if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0 || amount > SPRINT_CAP) return fail(`Enter a whole amount from ₹0 to ${inr(SPRINT_CAP)}.`);
    row = { status: 'approved', amount, review_note: text || null };
  } else if (decision === 'return') {
    if (!text) return fail('Add a note so the lead knows what to change.');
    row = { status: 'returned', amount: null, review_note: text };
  } else return fail('Choose approve or return.');
  const { data: saved, error } = await db().from('sprints').update({ ...row, reviewed_by: m.id, reviewed_at: new Date().toISOString() })
    .eq('id', s.id).eq('status', s.status).select('id'); // only if nobody changed it since it was loaded
  if (error) return fail(dbText(error));
  if (!saved?.length) return fail('This claim just changed. Reload the page and try again.');
  const who = s.lead?.name ?? 'Former lead';
  const what = row.status === 'approved' ? `approved ${inr(row.amount as number)}` : 'returned';
  await audit(m, 'sprint.review', `${who} · ${sprintName(s.starts_on)}, ${sprintRange(s.starts_on)}: ${what}${text ? ` · "${text.slice(0, 80)}"` : ''}`);
  refresh();
  return ok(row.status === 'approved' ? `Approved ${inr(row.amount as number)} for ${firstName(who)}` : `Returned to ${firstName(who)}`);
}

/* ---------------- leave, WFH, holidays, punch corrections ---------------- */
// People ask; their team lead (for employees and interns), the CEO or the super admin decides. Nobody decides their own
// request. Times are never edited directly: an approved correction is the only way a punch changes after the fact, and it
// stamps corrected_at on the day and writes the audit log, so tamper-proofing holds.
const leaveText = (e: DbErr) => (e.code === 'PGRST205' || e.code === '42P01' ? 'Leave is not set up yet. Run the latest database migration.' : e.message);
const span = fmtSpan;
/** May `actor` approve or decline a request from `owner`? */
async function canDecide(actor: Profile, owner: Profile | null) {
  if (!owner || owner.id === actor.id) return false;
  return actor.role === 'admin' || actor.role === 'superadmin' || isLeadOf(actor, owner);
}
const tell = (to: string, from: string, body: string) => db().from('messages').insert({ to_id: to, from_id: from, kind: 'note', body: body.slice(0, 1000) });

export async function requestLeave(input: { kind: LeaveKind; from: string; to: string; reason: string }): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('Only people who punch in can ask for leave.');
  const { today } = await getClock();
  const kind = input?.kind, from = input?.from, reason = str(input?.reason);
  const to = kind === 'half' ? from : input?.to;
  if (!isLeaveKind(kind)) return fail('Pick sick, casual, half day or work from home.');
  if (!isDate(from) || !isDate(to) || to < from) return fail('Pick a start date and an end date on or after it.');
  if (from < addDays(today, -30) || to > addDays(today, 180)) return fail('Leave can be asked for up to 30 days back and 6 months ahead.');
  if (Date.parse(to) - Date.parse(from) > 30 * 864e5) return fail('One request covers at most 31 days. Split a longer leave in two.');
  if (reason.length > 500) return fail('Keep the reason under 500 characters.');
  const overlap = db().from('leave_requests').select('starts_on, ends_on, kind, created_at, decided_at').eq('user_id', m.id)
    .in('status', ['pending', 'approved']).lte('starts_on', to).gte('ends_on', from);
  // leave may fall inside a stretch of work from home and wins on its days (leaveOn); only two of a kind can't overlap
  const { data: clash, error: e } = await (kind === 'wfh' ? overlap.eq('kind', 'wfh') : overlap.neq('kind', 'wfh')).limit(1);
  if (e) return fail(leaveText(e));
  if (clash?.length) return fail(addedByHand(clash[0]) ? `You’re already set to work from home on ${span(clash[0].starts_on, clash[0].ends_on)}.`
    : `You already have ${leaveLabel(clash[0].kind).toLowerCase()} for ${span(clash[0].starts_on, clash[0].ends_on)}. Cancel it first to change it.`);
  const { error } = await db().from('leave_requests').insert({ user_id: m.id, kind, starts_on: from, ends_on: to, reason: reason || null });
  if (error) return fail(leaveText(error));
  await audit(m, 'leave.request', `${leaveLabel(kind)} · ${span(from, to)}${reason ? ` · "${reason.slice(0, 80)}"` : ''}`);
  refresh();
  return ok(`${leaveLabel(kind)} requested for ${span(from, to)}`);
}

/** The person takes back their own request: a pending one any time, an approved one only before it starts. */
export async function cancelLeave(id: number): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('Please sign in again.');
  const { today } = await getClock();
  const { data: r, error: e } = await db().from('leave_requests').select('id, kind, starts_on, ends_on, status, created_at, decided_at').eq('id', Number(id)).eq('user_id', m.id).maybeSingle();
  if (e) return fail(leaveText(e));
  if (!r) return fail('Request not found.');
  if (addedByHand(r)) return fail('This work from home was set for you. Ask the CEO or the super admin to change it.');
  if (r.status !== 'pending' && !(r.status === 'approved' && r.starts_on > today)) return fail('Only a waiting request, or approved leave that hasn’t started, can be cancelled.');
  const { data, error } = await db().from('leave_requests').update({ status: 'cancelled' }).eq('id', r.id).eq('status', r.status).select('id');
  if (error) return fail(leaveText(error));
  if (!data?.length) return fail('This request just changed. Reload the page and try again.');
  await audit(m, 'leave.cancel', `${leaveLabel(r.kind)} · ${span(r.starts_on, r.ends_on)} (was ${r.status})`);
  refresh();
  return ok('Request cancelled');
}

export async function decideLeave(id: number, decision: 'approve' | 'reject', note: string): Promise<ActionResult> {
  const m = await me('lead', 'admin', 'superadmin');
  if (!m) return fail('Only a team lead, the CEO or the super admin can approve leave.');
  if (decision !== 'approve' && decision !== 'reject') return fail('Choose approve or decline.');
  const text = str(note);
  if (text.length > 500) return fail('Keep the note under 500 characters.');
  const { data: r, error: e } = await db().from('leave_requests').select('id, user_id, kind, starts_on, ends_on, status').eq('id', Number(id)).maybeSingle();
  if (e) return fail(leaveText(e));
  if (!r) return fail('Request not found.');
  const owner = await profileById(r.user_id);
  if (!(await canDecide(m, owner))) return fail(owner?.role === 'lead' ? 'Only the CEO or the super admin can approve a team lead’s leave.' : 'Only their team lead, the CEO or the super admin can decide this.');
  if (r.status !== 'pending') return fail('This request has already been decided.');
  const status: RequestStatus = decision === 'approve' ? 'approved' : 'rejected';
  const { data, error } = await db().from('leave_requests').update({ status, decided_by: m.id, decided_at: new Date().toISOString(), decision_note: text || null })
    .eq('id', r.id).eq('status', 'pending').select('id');
  if (error) return fail(leaveText(error));
  if (!data?.length) return fail('This request just changed. Reload the page and try again.');
  const what = `${leaveLabel(r.kind)} · ${span(r.starts_on, r.ends_on)}`;
  await audit(m, 'leave.decide', `${owner!.name} · ${what}: ${status}${text ? ` · "${text.slice(0, 80)}"` : ''}`);
  await tell(owner!.id, m.id, `Your ${leaveLabel(r.kind).toLowerCase()} for ${span(r.starts_on, r.ends_on)} was ${status === 'approved' ? 'approved' : 'declined'} by ${firstName(m.name)}.${text ? ` “${text}”` : ''}`);
  refresh();
  return ok(`${status === 'approved' ? 'Approved' : 'Declined'} ${firstName(owner!.name)}’s ${leaveLabel(r.kind).toLowerCase()}`);
}

/** The CEO and the super admin set company days, one or a run of up to 31: holidays (nobody is absent) or work-from-home days
 *  (everyone without leave of their own works from home), from BACKDATE days back, since a sudden closure is often marked once it
 *  has happened. All or nothing: a day that is already set stops the whole run. */
export async function addCompanyDays(input: { kind: DayKind; from: string; to: string; name: string }): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can set holidays and WFH days.');
  const { today } = await getClock();
  const kind = input?.kind, from = input?.from, to = input?.to, text = str(input?.name);
  if (kind !== 'holiday' && kind !== 'wfh') return fail('Pick holiday or work from home.');
  if (!isDate(from) || !isDate(to) || to < from) return fail('Pick a start date and an end date on or after it.');
  if (from < addDays(today, -BACKDATE) || to > addDays(today, 730)) return fail(`Pick dates from ${BACKDATE} days back up to two years ahead.`);
  if (daysBetween(from, to) > 31) return fail('Add at most 31 days at a time.');
  if (!text || text.length > 80) return fail(`Name the ${kind === 'wfh' ? 'WFH day' : 'holiday'} (up to 80 characters).`);
  const { data: taken, error: e } = await db().from('holidays').select('*').gte('day', from).lte('day', to).order('day');
  if (e) return fail(leaveText(e));
  if (taken?.length) {
    const what = (h: { kind?: string }) => (h.kind === 'wfh' ? 'a WFH day' : 'a holiday');
    return fail(taken.length === 1 ? `${fmtDateShort(taken[0].day)} is already ${what(taken[0])} (${taken[0].name}). Remove it first, or pick other dates.`
      : `${taken.length} of these days are already set: ${taken.slice(0, 3).map((h) => `${fmtDateShort(h.day)} (${h.name})`).join(', ')}${taken.length > 3 ? ', …' : ''}. Remove them first, or pick other dates.`);
  }
  const days = Array.from({ length: daysBetween(from, to) }, (_, i) => addDays(from, i));
  // a holiday leaves kind to the column default, so holidays still save before the WFH-days migration has run
  const { error } = await db().from('holidays').insert(days.map((day) => ({ day, name: text, created_by: m.id, ...(kind === 'wfh' ? { kind } : {}) })));
  if (error) return fail(error.code === 'PGRST204' || error.code === '42703'
    ? 'Work-from-home days need a one-time database update: run supabase/migrations/20261212000000_company_wfh_days.sql in the Supabase SQL editor, then try again.'
    : error.code === '23505' ? 'Some of these days were set a moment ago. Reload the page and try again.' : leaveText(error));
  await audit(m, kind === 'wfh' ? 'wfhday.add' : 'holiday.add', `${text} · ${span(from, to)} ${to.slice(0, 4)}`);
  refresh();
  return ok(`${text} added${days.length > 1 ? ` · ${days.length} days` : ''}`);
}

/** Remove a run of company days the list shows as one (a holiday or a work-from-home stretch). */
export async function removeCompanyDays(days: string[]): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can set holidays and WFH days.');
  if (!Array.isArray(days) || !days.length || days.length > 62 || !days.every(isDate)) return fail('Pick the days to remove.');
  const { data, error } = await db().from('holidays').delete().in('day', days).select('*');
  if (error) return fail(leaveText(error));
  if (!data?.length) return fail('Already removed. Reload the page.');
  const gone = data.map((h) => h.day as string).sort();
  await audit(m, data[0].kind === 'wfh' ? 'wfhday.remove' : 'holiday.remove', `${data[0].name} · ${span(gone[0], gone.at(-1)!)} ${gone[0].slice(0, 4)}`);
  refresh();
  return ok(`${data[0].name} removed`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The CEO and the super admin set work from home for chosen people, from BACKDATE days back. It is saved approved, decided the
 *  moment it is made (addedByHand), and each person gets a message. Leave of their own still wins on its days; work from home
 *  can't overlap. */
export async function addWfh(input: { userIds: string[]; from: string; to: string; note: string }): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can set work from home for others.');
  const { today } = await getClock();
  const ids = [...new Set(Array.isArray(input?.userIds) ? input.userIds : [])];
  const from = input?.from, to = input?.to, note = str(input?.note);
  if (!ids.length) return fail('Pick at least one person.');
  if (ids.length > 500 || !ids.every((id) => typeof id === 'string' && UUID.test(id))) return fail('Pick people from the list.');
  if (!isDate(from) || !isDate(to) || to < from) return fail('Pick a start date and an end date on or after it.');
  if (from < addDays(today, -BACKDATE) || to > addDays(today, 180)) return fail(`Pick dates from ${BACKDATE} days back up to 6 months ahead.`);
  if (daysBetween(from, to) > 31) return fail('Set at most 31 days at a time. Split a longer stretch in two.');
  if (note.length > 500) return fail('Keep the note under 500 characters.');
  const { data: people, error: pe } = await db().from('profiles').select('id, name, role, active').in('id', ids);
  if (pe) return fail(pe.message);
  if (people?.length !== ids.length || !people.every((p) => p.active && isWorkerRole(p.role))) return fail('Someone picked no longer punches in. Reload the page and pick again.');
  const { data: clash, error: ce } = await db().from('leave_requests').select('user_id, starts_on, ends_on, status').in('user_id', ids).eq('kind', 'wfh')
    .in('status', ['pending', 'approved']).lte('starts_on', to).gte('ends_on', from).order('starts_on');
  if (ce) return fail(leaveText(ce));
  if (clash?.length) {
    const nameOf = new Map(people.map((p) => [p.id as string, firstName(p.name)]));
    const who = [...new Map(clash.map((c) => [c.user_id as string, c])).values()];
    const c = who[0], n = nameOf.get(c.user_id);
    return fail(who.length === 1
      ? `${n} ${c.status === 'pending' ? 'has asked for' : 'already has'} work from home on ${span(c.starts_on, c.ends_on)}. ${c.status === 'pending' ? `Approve that instead, or take ${n} out` : `Take ${n} out`}, or change the dates.`
      : `${who.length} of them already have work from home on some of these days: ${who.slice(0, 4).map((x) => nameOf.get(x.user_id)).join(', ')}${who.length > 4 ? ', …' : ''}. Take them out, or change the dates.`);
  }
  const now = new Date().toISOString();
  const { error } = await db().from('leave_requests').insert(ids.map((id) => ({
    user_id: id, kind: 'wfh', starts_on: from, ends_on: to, status: 'approved', decided_by: m.id, decided_at: now, created_at: now, decision_note: note || null,
  })));
  if (error) return fail(leaveText(error));
  const names = people.map((p) => p.name as string).sort();
  const over = to < today; // every day of it has passed: it records what happened, with nothing left to punch in for
  await audit(m, 'wfh.set', `${names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ')} · ${span(from, to)}${note ? ` · "${note.slice(0, 80)}"` : ''}`);
  await db().from('messages').insert(ids.map((id) => ({
    to_id: id, from_id: m.id, kind: 'note',
    body: `${firstName(m.name)} ${over ? 'marked you as working from home on' : 'set you to work from home on'} ${span(from, to)}.${over ? '' : ' Punch in as usual when you start.'}${note ? ` “${note}”` : ''}`.slice(0, 1000),
  })));
  refresh();
  return ok(`Work from home ${over ? 'marked' : 'set'} for ${people.length === 1 ? firstName(people[0].name) : plural(people.length, 'person')} · ${span(from, to)}`);
}

/** Take back work from home set by hand, for one person or everyone in one entry. What hasn't started is cancelled; what has
 *  started ends yesterday, so the days already worked from home stay that way; what is over (marked after the fact, at most
 *  BACKDATE days back, often by mistake) is removed whole. Each person gets a message. */
export async function removeWfh(ids: number[]): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can change work from home set for others.');
  const { today } = await getClock();
  const want = [...new Set(Array.isArray(ids) ? ids.map(Number) : [])];
  if (!want.length || want.length > 500 || !want.every(Number.isSafeInteger)) return fail('Pick whose work from home to cancel.');
  const { data: rows, error: e } = await db().from('leave_requests').select('id, user_id, kind, starts_on, ends_on, status, created_at, decided_at').in('id', want);
  if (e) return fail(leaveText(e));
  const live = (rows ?? []).filter((r) => r.kind === 'wfh' && r.status === 'approved' && addedByHand(r) && r.ends_on >= addDays(today, -BACKDATE));
  if (live.length !== want.length) return fail('This just changed. Reload the page and try again.');
  const idsOf = (keep: (r: (typeof live)[number]) => boolean) => live.filter(keep).map((r) => r.id as number);
  const later = idsOf((r) => r.starts_on >= today), started = idsOf((r) => r.starts_on < today && r.ends_on >= today), over = idsOf((r) => r.ends_on < today);
  // each write only touches rows still approved (and, for those running, not ended), so a second click changes nothing
  const [a, b] = await Promise.all([
    later.length + over.length ? db().from('leave_requests').update({ status: 'cancelled' }).in('id', [...later, ...over]).eq('status', 'approved').select('id') : null,
    started.length ? db().from('leave_requests').update({ ends_on: addDays(today, -1) }).in('id', started).eq('status', 'approved').gte('ends_on', today).select('id') : null,
  ]);
  const error = a?.error ?? b?.error;
  if (error) return fail(leaveText(error));
  if ((a?.data?.length ?? 0) + (b?.data?.length ?? 0) !== live.length) return fail('Some of this just changed. Reload the page to see where it stands.');
  const { data: owners } = await db().from('profiles').select('id, name').in('id', live.map((r) => r.user_id));
  const nameOf = new Map((owners ?? []).map((p) => [p.id as string, p.name as string]));
  const left = (r: { starts_on: string; ends_on: string }) => span(r.starts_on < today ? today : r.starts_on, r.ends_on);
  const names = live.map((r) => nameOf.get(r.user_id) ?? 'Someone').sort();
  await audit(m, 'wfh.remove', `${names.length > 6 ? `${names.slice(0, 6).join(', ')} and ${names.length - 6} more` : names.join(', ')} · ${span(live[0].starts_on, live[0].ends_on)}`
    + (started.length ? ` (ends ${fmtDateShort(addDays(today, -1))} for those already started)` : '') + (over.length ? ' (already over: removed)' : ''));
  await db().from('messages').insert(live.map((r) => ({
    to_id: r.user_id, from_id: m.id, kind: 'note',
    body: r.ends_on < today ? `${firstName(m.name)} removed the work from home marked for you on ${span(r.starts_on, r.ends_on)}.` : `${firstName(m.name)} cancelled your work from home for ${left(r)}.`,
  })));
  refresh();
  return ok(`Work from home ${over.length === live.length ? 'removed' : 'cancelled'} for ${live.length === 1 ? firstName(names[0]) : plural(live.length, 'person')}`);
}

type AttRow = { id: number; date: string; punch_in: string; punch_out: string | null; punch_in_2: string | null; punch_out_2: string | null };
/** The shift a correction would close on a day's record, or null when nothing is open. */
const openShift = (a: AttRow) =>
  !a.punch_out ? { col: 'punch_out' as const, start: a.punch_in } : a.punch_in_2 && !a.punch_out_2 ? { col: 'punch_out_2' as const, start: a.punch_in_2 } : null;
/** A clock time on `date`, or the next morning when it is earlier than `after` (a shift that ran past midnight). */
const timeAfter = (date: string, time: string, tz: string, after: string) => {
  const t = zonedIso(date, time, tz);
  return t <= after ? zonedIso(addDays(date, 1), time, tz) : t;
};

/** Ask to close a forgotten punch-out, or to record a day that was never punched. */
export async function requestCorrection(input: { date: string; in?: string; out: string; reason: string }): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('Only people who punch in can ask for a correction.');
  const { today, tz } = await getClock();
  const date = input?.date, reason = str(input?.reason);
  if (!isDate(date) || date > today || date < addDays(today, -30)) return fail('Pick a day in the last 30 days.');
  if (!isTime(input?.out)) return fail('Enter the time you finished.');
  if (!reason || reason.length > 500) return fail('Say briefly what happened (up to 500 characters).');
  const { data: a, error: e } = await db().from('attendance').select('id, date, punch_in, punch_out, punch_in_2, punch_out_2').eq('user_id', m.id).eq('date', date).maybeSingle();
  if (e) return fail(e.message);
  let wantIn: string | null = null, wantOut: string, label: string;
  if (a) {
    const open = openShift(a as AttRow);
    if (!open) return fail(`${fmtDateShort(date)} already has a punch-out. Only a missed punch-out can be corrected.`);
    if (Date.now() - Date.parse(open.start) < SHIFT_MAX) return fail('You are still punched in. Use Punch out at the top.'); // even past midnight
    wantOut = timeAfter(date, input.out, tz, open.start);
    if (Date.parse(wantOut) - Date.parse(open.start) > SHIFT_MAX) return fail('A shift can be at most 16 hours.');
    label = `punch-out at ${fmtTime(wantOut, tz)} on ${fmtDateShort(date)}`;
  } else {
    if (!isTime(input?.in)) return fail('You didn’t punch in that day: enter when you started too.');
    wantIn = zonedIso(date, input.in!, tz);
    wantOut = timeAfter(date, input.out, tz, wantIn);
    if (Date.parse(wantOut) - Date.parse(wantIn) > SHIFT_MAX) return fail('A shift can be at most 16 hours.');
    label = `${fmtTime(wantIn, tz)} – ${fmtTime(wantOut, tz)} on ${fmtDateShort(date)}`;
  }
  if (Date.parse(wantOut) > Date.now()) return fail('That time hasn’t happened yet.');
  const { error } = await db().from('corrections').insert({ user_id: m.id, date, want_in: wantIn, want_out: wantOut, reason });
  if (error) return fail(error.code === '23505' ? `You already asked for a correction on ${fmtDateShort(date)}. Cancel it to send a new one.` : leaveText(error));
  await audit(m, 'correction.request', `${label} · "${reason.slice(0, 80)}"`);
  refresh();
  return ok('Correction sent for approval');
}

export async function cancelCorrection(id: number): Promise<ActionResult> {
  const m = await me('lead', 'employee', 'intern');
  if (!m) return fail('Please sign in again.');
  const { data, error } = await db().from('corrections').update({ status: 'cancelled' }).eq('id', Number(id)).eq('user_id', m.id).eq('status', 'pending').select('date');
  if (error) return fail(leaveText(error));
  if (!data?.length) return fail('Only a correction that is still waiting can be cancelled.');
  await audit(m, 'correction.cancel', fmtDateShort(data[0].date));
  refresh();
  return ok('Correction cancelled');
}

export async function decideCorrection(id: number, decision: 'approve' | 'reject', note: string): Promise<ActionResult> {
  const m = await me('lead', 'admin', 'superadmin');
  if (!m) return fail('Only a team lead, the CEO or the super admin can approve corrections.');
  if (decision !== 'approve' && decision !== 'reject') return fail('Choose approve or decline.');
  const text = str(note);
  if (text.length > 500) return fail('Keep the note under 500 characters.');
  if (decision === 'reject' && !text) return fail('Add a note so they know why.');
  const { data: c, error: e } = await db().from('corrections').select('id, user_id, date, want_in, want_out, status').eq('id', Number(id)).maybeSingle();
  if (e) return fail(leaveText(e));
  if (!c) return fail('Correction not found.');
  const owner = await profileById(c.user_id);
  if (!(await canDecide(m, owner))) return fail(owner?.role === 'lead' ? 'Only the CEO or the super admin can correct a team lead’s punch.' : 'Only their team lead, the CEO or the super admin can decide this.');
  if (c.status !== 'pending') return fail('This correction has already been decided.');
  const { tz } = await getClock();
  const now = new Date().toISOString();
  const what = c.want_in ? `${fmtTime(c.want_in, tz)} – ${fmtTime(c.want_out, tz)}` : `punch-out at ${fmtTime(c.want_out, tz)}`;

  const status: RequestStatus = decision === 'approve' ? 'approved' : 'rejected';
  // Re-read the day: it may have changed since the request (a punch-out, or another correction).
  const { data: a, error: e2 } = await db().from('attendance').select('id, date, punch_in, punch_out, punch_in_2, punch_out_2').eq('user_id', c.user_id).eq('date', c.date).maybeSingle();
  if (e2) return fail(e2.message);
  const open = a ? openShift(a as AttRow) : null;
  if (status === 'approved') {
    if (c.want_in && a) return fail('That day has a punch now, so this full-day correction no longer fits. Decline it and ask them to send a new one.');
    if (!c.want_in && !open) return fail('That day has no open shift any more. Decline this correction.');
    if (open && Date.parse(c.want_out) < Date.parse(open.start)) return fail('The asked time is before that shift started. Decline this correction.');
  }
  // Claim the request first, so two approvers can't both apply it; undo the claim if the day can't be written.
  const { data: saved, error } = await db().from('corrections').update({ status, decided_by: m.id, decided_at: now, decision_note: text || null })
    .eq('id', c.id).eq('status', 'pending').select('id');
  if (error) return fail(leaveText(error));
  if (!saved?.length) return fail('This correction just changed. Reload the page and try again.');
  if (status === 'approved') {
    const write = c.want_in
      ? await db().from('attendance').insert({ user_id: c.user_id, date: c.date, punch_in: c.want_in, punch_out: c.want_out, corrected_at: now }).select('id')
      : await db().from('attendance').update({ [open!.col]: c.want_out, corrected_at: now }).eq('id', a!.id).is(open!.col, null).select('id');
    if (write.error || !write.data?.length) {
      await db().from('corrections').update({ status: 'pending', decided_by: null, decided_at: null, decision_note: null }).eq('id', c.id);
      return fail(write.error && write.error.code !== '23505' ? write.error.message : 'That day just changed. Reload and try again.');
    }
  }
  await audit(m, 'correction.decide', `${owner!.name} · ${fmtDateShort(c.date)} ${what}: ${status}${text ? ` · "${text.slice(0, 80)}"` : ''}`);
  await tell(owner!.id, m.id, `Your correction for ${fmtDateShort(c.date)} (${what}) was ${status === 'approved' ? 'approved' : 'declined'} by ${firstName(m.name)}.${text ? ` “${text}”` : ''}`);
  refresh();
  return ok(`${status === 'approved' ? 'Approved' : 'Declined'} ${firstName(owner!.name)}’s correction`);
}

/* ---------------- client portal ---------------- */
// Clients follow the projects they are given and ask for new ones; the CEO and the super admin manage clients and answer.
// Client tables come with migration 20261213000000_client_portal.sql.
const clientText = (e: DbErr) => (e.code === 'PGRST205' || e.code === '42P01' ? 'The client portal is not set up yet. Run the latest database migration.' : e.message);
const NAME_MAX = 80;

/** The CEO or the super admin adds a client: a sign-in for the Client door and, optionally, the projects they can follow. */
export async function createClientAccount(input: { name: string; company: string; username: string; password: string; projectIds?: number[] }): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can add clients.');
  const name = str(input?.name), company = str(input?.company), username = str(input?.username).toLowerCase();
  if (!name || name.length > NAME_MAX) return fail('Enter the contact person’s name (up to 80 characters).');
  if (!company || company.length > NAME_MAX) return fail('Enter the company (up to 80 characters).');
  if (!USERNAME.test(username)) return fail('Username must be 3–32 lowercase letters, numbers, dots, dashes or underscores.');
  if (typeof input.password !== 'string' || input.password.length < 8) return fail('Password must be at least 8 characters.');
  const ids = [...new Set((Array.isArray(input.projectIds) ? input.projectIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const [staff, taken] = await Promise.all([
    db().from('profiles').select('id').eq('username', username).maybeSingle(),
    db().from('clients').select('id').eq('username', username).maybeSingle(),
  ]);
  if (taken.error) return fail(clientText(taken.error));
  if (staff.data || taken.data) return fail('That username is already taken.');

  const created = await db().auth.admin.createUser({ email: usernameToEmail(username), password: input.password, email_confirm: true, user_metadata: { name, company } });
  if (created.error || !created.data.user) return fail(created.error?.message ?? 'Could not create the account.');
  const id = created.data.user.id;
  const { error } = await db().from('clients').insert({ id, username, name, company, created_by: m.id });
  if (error) {
    await db().auth.admin.deleteUser(id); // don't leave a sign-in without a client
    return fail(clientText(error));
  }
  if (ids.length) {
    const { error: e2 } = await db().from('client_projects').insert(ids.map((project_id) => ({ client_id: id, project_id })));
    if (e2) { refresh(); return fail(`${name} was added, but their projects weren’t: ${e2.message}`); }
  }
  await audit(m, 'clients.create', `${name} (@${username}) for ${company}${ids.length ? ` · ${plural(ids.length, 'project')}` : ''}`);
  refresh();
  return ok(`${name} added`);
}

/** Rename, reset the password, deactivate (blocked at sign-in) or reactivate a client. */
export async function updateClientAccount(id: string, patch: { name?: string; company?: string; active?: boolean; password?: string }): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can change clients.');
  const { data, error: e } = await db().from('clients').select('id, username, name, company, active').eq('id', String(id)).maybeSingle();
  if (e) return fail(clientText(e));
  const c = data as ClientAccount | null;
  if (!c) return fail('Client not found.');
  const row: Partial<ClientAccount> = {};
  const changes: string[] = [];
  if (patch.name !== undefined) {
    const name = str(patch.name);
    if (!name || name.length > NAME_MAX) return fail('Enter the contact person’s name (up to 80 characters).');
    if (name !== c.name) { row.name = name; changes.push(`name → ${name}`); }
  }
  if (patch.company !== undefined) {
    const company = str(patch.company);
    if (!company || company.length > NAME_MAX) return fail('Enter the company (up to 80 characters).');
    if (company !== c.company) { row.company = company; changes.push(`company → ${company}`); }
  }
  if (patch.password !== undefined && (typeof patch.password !== 'string' || patch.password.length < 8)) return fail('Password must be at least 8 characters.');
  if (patch.password !== undefined) {
    const { error } = await db().auth.admin.updateUserById(c.id, { password: patch.password });
    if (error) return fail(error.message);
    changes.push('password reset');
  }
  if (patch.active !== undefined && !!patch.active !== c.active) {
    // as for staff: the ban blocks sign-in and token refresh; active=false closes the portal
    const { error } = await db().auth.admin.updateUserById(c.id, { ban_duration: patch.active ? 'none' : '876000h' });
    if (error) return fail(error.message);
    row.active = !!patch.active; changes.push(row.active ? 'reactivated' : 'deactivated');
  }
  if (Object.keys(row).length) {
    const { error } = await db().from('clients').update(row).eq('id', c.id);
    if (error) return fail(clientText(error));
  }
  if (!changes.length) return ok();
  await audit(m, 'clients.update', `${c.name} (${c.company}): ${changes.join(', ')}`);
  refresh();
  return ok(row.active === false ? `${c.name} deactivated` : row.active ? `${c.name} reactivated` : changes.length === 1 && patch.password !== undefined ? `Password reset for ${c.name}` : 'Client saved');
}

/** Give a client a project to follow, or take it away. */
export async function setClientProject(clientId: string, projectId: number, on: boolean): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can give clients projects.');
  const [c, p] = await Promise.all([
    db().from('clients').select('id, name, company').eq('id', String(clientId)).maybeSingle(),
    db().from('projects').select('id, name').eq('id', Number(projectId)).maybeSingle(),
  ]);
  if (c.error) return fail(clientText(c.error));
  if (p.error) return fail(dbText(p.error));
  if (!c.data || !p.data) return fail(c.data ? 'Project not found.' : 'Client not found.');
  const { error } = on
    ? await db().from('client_projects').upsert({ client_id: c.data.id, project_id: p.data.id }, { onConflict: 'client_id,project_id', ignoreDuplicates: true })
    : await db().from('client_projects').delete().eq('client_id', c.data.id).eq('project_id', p.data.id);
  if (error) return fail(clientText(error));
  await audit(m, 'clients.projects', `${c.data.name} (${c.data.company}) ${on ? 'can now follow' : 'no longer follows'} ${p.data.name}`);
  refresh();
  return ok(on ? `${c.data.company} can now follow ${p.data.name}` : `${p.data.name} taken away from ${c.data.company}`);
}

/** A client asks for a new project. At most ten wait at once. */
export async function requestProject(input: { name: string; details: string; wantedBy?: string | null }): Promise<ActionResult> {
  const c = await getClient();
  if (!c) return fail('Please sign in again.');
  const name = str(input?.name), details = str(input?.details), wantedBy = input?.wantedBy ? String(input.wantedBy) : null;
  if (!name || name.length > NAME_MAX) return fail('Give the project a name (up to 80 characters).');
  if (!details || details.length > 2000) return fail('Tell us what you need (up to 2,000 characters).');
  if (wantedBy && !isDate(wantedBy)) return fail('Pick a valid date.');
  if (wantedBy && wantedBy < (await getClock()).today) return fail('Pick a date from today on.');
  const { count, error: e } = await db().from('client_requests').select('id', { count: 'exact', head: true }).eq('client_id', c.id).eq('status', 'waiting');
  if (e) return fail(clientText(e));
  if ((count ?? 0) >= 10) return fail('Ten requests are already waiting. Withdraw one, or wait for an answer.');
  const { error } = await db().from('client_requests').insert({ client_id: c.id, name, details, wanted_by: wantedBy });
  if (error) return fail(clientText(error));
  await auditClient(c, 'client.request', `asked for “${name}”`);
  refresh();
  return ok('Request sent. We’ll get back to you here.');
}

/** A client takes back a request that is still waiting. */
export async function withdrawRequest(id: number): Promise<ActionResult> {
  const c = await getClient();
  if (!c) return fail('Please sign in again.');
  const { data, error } = await db().from('client_requests').delete().eq('id', Number(id)).eq('client_id', c.id).eq('status', 'waiting').select('name');
  if (error) return fail(clientText(error));
  if (!data?.length) return fail('Only a request that is still waiting can be withdrawn.');
  await auditClient(c, 'client.withdraw', `withdrew “${data[0].name}”`);
  refresh();
  return ok('Request withdrawn');
}

/** The CEO or the super admin answers a request: accept it as a new client project (or one that exists), which the client
 *  then follows, or decline it with a note the client reads. */
export async function decideRequest(id: number, input: { decision: 'accept' | 'decline'; projectId?: number | null; name?: string; note?: string }): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can answer requests.');
  const note = str(input?.note);
  if (note.length > 1000) return fail('Keep the note under 1,000 characters.');
  const { data, error: e } = await db().from('client_requests').select('id, client_id, name, status, client:clients(name, company)').eq('id', Number(id)).maybeSingle();
  if (e) return fail(clientText(e));
  const r = data as unknown as { id: number; client_id: string; name: string; status: ProjectRequestStatus; client: { name: string; company: string } | null } | null;
  if (!r?.client) return fail('Request not found.');
  if (r.status !== 'waiting') return fail('This request has already been answered.');
  const who = `${r.client.name} (${r.client.company})`;
  const answer = (row: Record<string, unknown>) => db().from('client_requests')
    .update({ ...row, decided_by: m.id, decided_at: new Date().toISOString(), decision_note: note || null }).eq('id', r.id).eq('status', 'waiting').select('id');

  if (input?.decision === 'decline') {
    if (!note) return fail('Add a short note so the client knows why.');
    const { data: done, error } = await answer({ status: 'declined' });
    if (error) return fail(clientText(error));
    if (!done?.length) return fail('This request has already been answered.');
    await audit(m, 'clients.decline', `${who}: “${r.name}”. ${note}`);
    refresh();
    return ok('Request declined');
  }
  if (input?.decision !== 'accept') return fail('Choose accept or decline.');

  let project: { id: number; name: string };
  const isNew = !input.projectId;
  if (!isNew) {
    const { data: p, error } = await db().from('projects').select('id, name').eq('id', Number(input.projectId)).maybeSingle();
    if (error) return fail(dbText(error));
    if (!p) return fail('Project not found.');
    project = p;
  } else {
    const name = str(input.name) || r.name;
    if (name.length > NAME_MAX) return fail('Keep the project name under 80 characters.');
    const { data: p, error } = await db().from('projects').insert({ name, kind: 'client', client: r.client.company, created_by: m.id }).select('id, name').single();
    if (error) return fail(error.code === '23505' ? 'A project with that name already exists. Choose it under “Existing project”, or pick another name.' : dbText(error));
    project = p;
  }
  const { data: done, error } = await answer({ status: 'accepted', project_id: project.id });
  if (error || !done?.length) {
    if (isNew) await db().from('projects').delete().eq('id', project.id); // someone else answered first: undo the new project
    return fail(error ? clientText(error) : 'This request has already been answered.');
  }
  const { error: e2 } = await db().from('client_projects').upsert({ client_id: r.client_id, project_id: project.id }, { onConflict: 'client_id,project_id', ignoreDuplicates: true });
  if (e2) { refresh(); return fail(`Accepted, but ${r.client.company} can’t follow the project yet: ${e2.message}`); }
  await audit(m, 'clients.accept', `${who}: “${r.name}” → ${project.name}${isNew ? ' (new client project)' : ''}`);
  refresh();
  return ok(`Accepted. ${r.client.company} can now follow ${project.name}.`);
}

/* ---------------- project modules, team and conversation ---------------- */
// A project's leads, the CEO and the super admin split it into modules, name its team and talk with its clients.
// Tables come with migration 20261214000000_project_modules.sql.
const modText = (e: DbErr) => (e.code === 'PGRST205' || e.code === '42P01' ? 'Project modules are not set up yet. Run the latest database migration.' : e.message);

/** The caller, if they run this project (the CEO, the super admin or a lead working on it), and the project; else why not. */
async function runProject(projectId: unknown): Promise<{ m: Profile; p: { id: number; name: string } } | string> {
  const m = await me('admin', 'superadmin', 'lead');
  if (!m) return 'Only the project’s leads, the CEO and the super admin can change this.';
  const id = Number(projectId);
  if (!Number.isInteger(id)) return 'Project not found.';
  const { data: p, error } = await db().from('projects').select('id, name, archived').eq('id', id).maybeSingle();
  if (error) return error.message;
  if (!p) return 'Project not found.';
  if (p.archived) return 'Archived projects cannot be changed.';
  if (m.role === 'lead') {
    const { data: pick, error: e } = await db().from('lead_projects').select('id').eq('lead_id', m.id).eq('project_id', id).maybeSingle();
    if (e) return e.message;
    if (!pick) return 'Only leads working on this project can change it.';
  }
  return { m, p };
}
/** Management assigns active project leads; clients and other staff cannot change assignments. */
export async function assignProjectLead(projectId: number, leadId: string, assigned: boolean): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can assign project leads.');
  if (!Number.isInteger(projectId) || typeof leadId !== 'string' || typeof assigned !== 'boolean') return fail('Choose a project and team lead.');
  const [{ data: p, error }, lead] = await Promise.all([
    db().from('projects').select('id, name, archived').eq('id', projectId).maybeSingle(),
    profileById(leadId),
  ]);
  if (error) return fail(dbText(error));
  if (!p || p.archived) return fail('Choose an active project.');
  if (!lead || lead.role !== 'lead' || (assigned && !lead.active)) return fail('Choose an active team lead.');
  const result = assigned
    ? await db().from('lead_projects').upsert({ project_id: p.id, lead_id: lead.id }, { onConflict: 'lead_id,project_id', ignoreDuplicates: true })
    : await db().from('lead_projects').delete().eq('project_id', p.id).eq('lead_id', lead.id);
  if (result.error) return fail(dbText(result.error));
  await audit(m, 'project.lead', `${p.name}: ${assigned ? 'assigned' : 'removed'} team lead ${lead.name}`);
  refresh();
  return ok(assigned ? 'Team lead assigned' : 'Team lead removed');
}

/** Someone who can be put in charge or on the team: an active member of staff (not the super admin). */
async function staffer(id: unknown) {
  const u = id ? await profileById(String(id)) : null;
  return u?.active && u.role !== 'superadmin' ? u : null;
}
type ModuleInput = { name?: string; details?: string | null; status?: string; progress?: number; ownerId?: string | null; dueOn?: string | null };
/** Checks a module's fields; returns the row to write, or why not. */
async function moduleRow(input: ModuleInput, creating: boolean): Promise<Record<string, unknown> | string> {
  const row: Record<string, unknown> = {};
  if (creating || input.name !== undefined) {
    const name = str(input.name);
    if (!name || name.length > NAME_MAX) return 'Name the module (up to 80 characters).';
    row.name = name;
  }
  if (input.details !== undefined) {
    const details = str(input.details);
    if (details.length > 500) return 'Keep the details under 500 characters.';
    row.details = details || null;
  }
  if (input.status !== undefined) {
    if (!isModuleStatus(input.status)) return 'Pick a status.';
    row.status = input.status;
    if (input.status === 'done') row.progress = 100;
  }
  if (input.progress !== undefined && row.progress === undefined) {
    const n = Number(input.progress);
    if (!Number.isInteger(n) || n < 0 || n > 100) return 'Progress goes from 0 to 100.';
    row.progress = n;
  }
  if (input.ownerId !== undefined) {
    if (input.ownerId && !(await staffer(input.ownerId))) return 'Pick someone on the team to be in charge.';
    row.owner_id = input.ownerId || null;
  }
  if (input.dueOn !== undefined) {
    if (input.dueOn && !isDate(input.dueOn)) return 'Pick a valid due date.';
    row.due_on = input.dueOn || null;
  }
  return row;
}

export async function addModule(projectId: number, input: ModuleInput): Promise<ActionResult> {
  const run = await runProject(projectId);
  if (typeof run === 'string') return fail(run);
  if (input?.ownerId) {
    const owner = await profileById(input.ownerId);
    if (!owner || !canAssignTeamTask(run.m, owner, run.m.role === 'lead' ? await leadTeam(run.m.id) : null)) return fail('Choose a member of your team.');
  }
  const row = await moduleRow(input ?? {}, true);
  if (typeof row === 'string') return fail(row);
  const { count, error: e } = await db().from('project_modules').select('id', { count: 'exact', head: true }).eq('project_id', run.p.id);
  if (e) return fail(modText(e));
  if ((count ?? 0) >= 60) return fail('A project can have up to 60 modules.');
  const { data: saved, error } = await db().from('project_modules').insert({ ...row, project_id: run.p.id, created_by: run.m.id }).select('name, status, progress, due_on, owner_id').single();
  if (error) return fail(modText(error));
  await audit(run.m, 'project.module', `${run.p.name}: added module “${row.name}”`);
  const notified = await notifyProjectTask(run.m, run.p, saved, 'added a task.', saved.owner_id);
  refresh();
  return ok(notified ? 'Task added' : 'Task added; notification delivery failed.');
}

/** Changes a module. A module marked done is at 100%. The person in charge may move its status and progress themselves. */
export async function updateModule(id: number, patch: ModuleInput): Promise<ActionResult> {
  const { data: mod, error: e } = await db().from('project_modules').select('id, project_id, name, status, progress, owner_id, due_on').eq('id', Number(id)).maybeSingle();
  if (e) return fail(modText(e));
  if (!mod) return fail('Module not found.');
  let run = await runProject(mod.project_id);
  if (typeof run === 'string') {
    const m = await getMe();
    const own = !!m && mod.owner_id === m.id && Object.keys(patch ?? {}).every((k) => k === 'status' || k === 'progress');
    if (!own) return fail(run);
    if (m && ['employee', 'intern'].includes(m.role) && !(await workerProjectDesk(mod.project_id, m))) return fail('This project is not available to your team.');
    const { data: p } = await db().from('projects').select('id, name, archived').eq('id', mod.project_id).maybeSingle();
    if (!p) return fail('Project not found.');
    if (p.archived) return fail('Archived projects cannot be changed.');
    run = { m: m!, p };
  }
  if (patch?.ownerId) {
    const owner = await profileById(patch.ownerId);
    if (!owner || !canAssignTeamTask(run.m, owner, run.m.role === 'lead' ? await leadTeam(run.m.id) : null)) return fail('Choose a member of your team.');
  }
  const row = await moduleRow(patch ?? {}, false);
  if (typeof row === 'string') return fail(row);
  if (!Object.keys(row).length) return ok();
  // leaving "done" by sliding progress back down also leaves the status
  if (row.progress !== undefined && row.progress !== 100 && row.status === undefined && mod.status === 'done') row.status = 'testing';
  let mutation = db().from('project_modules').update({ ...row, updated_at: new Date().toISOString() }).eq('id', mod.id);
  if (['employee', 'intern'].includes(run.m.role)) mutation = mutation.eq('owner_id', run.m.id);
  const { data: saved, error } = await mutation.select('name, status, progress, due_on, owner_id').maybeSingle();
  if (error) return fail(modText(error));
  if (!saved) return fail('This assignment changed. Refresh and try again.');
  if (row.status !== undefined && row.status !== mod.status) await audit(run.m, 'project.module', `${run.p.name}: “${mod.name}” is now ${row.status}`);
  const notified = taskProgressChanged(mod, saved) ? await notifyProjectTask(run.m, run.p, saved, 'updated task progress.', saved.owner_id !== mod.owner_id ? saved.owner_id : null) : true;
  refresh();
  return ok((row.status === 'done' && mod.status !== 'done' ? `${mod.name} is done` : 'Task saved') + (notified ? '' : '; notification delivery failed.'));
}

/** Members record project work for themselves; assignment and reassignment remain with project managers. */
export async function recordProjectWork(input: { projectId: number; moduleId?: number | null; phaseId?: number | null; title?: string; summary: string; status: string; progress: number }): Promise<ActionResult & { moduleId?: number }> {
  const m = await me('employee', 'intern');
  if (!m) return fail('Only team members can record work here.');
  if (!Number.isInteger(input?.projectId)) return fail('Choose a project.');
  const desk = await workerProjectDesk(input.projectId, m);
  if (!desk?.ready) return fail('This project is not available to your team.');
  const summary = str(input.summary);
  if (!summary || summary.length > 400) return fail('Describe your work in up to 400 characters.');
  if (!isModuleStatus(input.status) || !Number.isInteger(input.progress) || input.progress < 0 || input.progress > 100) return fail('Choose a valid status and progress from 0 to 100.');
  const row = await moduleRow({ status: input.status, progress: input.progress }, false);
  if (typeof row === 'string') return fail(row);
  let moduleId: number;
  let title: string;
  if (input.moduleId != null) {
    const module = desk.modules.find((task) => task.id === input.moduleId && !isPhase(task.name));
    if (!module) return fail('Choose one of your own assigned tasks.');
    title = module.name;
    const { data, error } = await db().from('project_modules').update({ ...row, updated_at: new Date().toISOString() })
      .eq('id', module.id).eq('project_id', desk.project.id).eq('owner_id', m.id).select('id');
    if (error) return fail(modText(error));
    if (!data?.length) return fail('This assignment changed. Refresh and try again.');
    moduleId = module.id;
  } else {
    title = str(input.title);
    if (!title || title.length > 80 || isPhase(title)) return fail('Give the task a name of up to 80 characters.');
    const phase = desk.phases.find((p) => p.id === input.phaseId);
    if (desk.phases.length && !phase) return fail('Choose the phase this work belongs to.');
    if (input.phaseId != null && !phase) return fail('Phase not found.');
    const { count, error: countError } = await db().from('project_modules').select('id', { head: true, count: 'exact' }).eq('project_id', desk.project.id);
    if (countError) return fail(modText(countError));
    if ((count ?? 0) >= 60) return fail('This project has reached its task limit.');
    const details = phase ? `Phase ${phase.name.match(/\d+/)![0]}: ${summary}` : summary;
    const { data, error } = await db().from('project_modules').insert({ ...row, name: title, details, project_id: desk.project.id, owner_id: m.id, created_by: m.id }).select('id').single();
    if (error) return fail(modText(error));
    moduleId = data.id;
  }
  const { error } = await db().from('project_notes').insert({ project_id: desk.project.id, author_id: m.id,
    body: `Work update: ${title}\n${summary}\nStatus: ${row.status} · Progress: ${row.progress}%` });
  await audit(m, 'project.work', `${desk.project.name}: recorded work on “${title}” (task ${moduleId})`);
  const notified = await notifyProjectTask(m, desk.project, { name: title, status: String(row.status), progress: Number(row.progress) }, `recorded a work update: ${summary}`);
  refresh();
  if (error) return { ...fail('Task progress was saved, but the work note could not be recorded. Please add the note again.'), moduleId };
  return { ...ok(notified ? 'Work recorded and lead notified' : 'Work recorded; lead notification could not be delivered.'), moduleId };
}

export async function deleteModule(id: number): Promise<ActionResult> {
  const { data: mod, error: e } = await db().from('project_modules').select('id, project_id, name').eq('id', Number(id)).maybeSingle();
  if (e) return fail(modText(e));
  if (!mod) return fail('Module not found.');
  const run = await runProject(mod.project_id);
  if (typeof run === 'string') return fail(run);
  const { error } = await db().from('project_modules').delete().eq('id', mod.id);
  if (error) return fail(modText(error));
  await audit(run.m, 'project.module', `${run.p.name}: removed module “${mod.name}”`);
  refresh();
  return ok('Module removed');
}

/** Puts someone on the project's team with a role ("Frontend", "QA"), changes their role, or (role null) takes them off. */
export async function setProjectMember(projectId: number, userId: string, role: string | null): Promise<ActionResult> {
  const run = await runProject(projectId);
  if (typeof run === 'string') return fail(run);
  const u = await staffer(userId);
  if (!u) return fail('Person not found.');
  if (role === null) {
    const { error } = await db().from('project_members').delete().eq('project_id', run.p.id).eq('user_id', u.id);
    if (error) return fail(modText(error));
    await audit(run.m, 'project.team', `${run.p.name}: took ${u.name} off the team`);
    refresh();
    return ok(`${firstName(u.name)} is off the team`);
  }
  const r = str(role);
  if (!r || r.length > 60) return fail('Say what they do on the project (up to 60 characters).');
  const { error } = await db().from('project_members').upsert({ project_id: run.p.id, user_id: u.id, role: r }, { onConflict: 'project_id,user_id' });
  if (error) return fail(modText(error));
  await audit(run.m, 'project.team', `${run.p.name}: ${u.name} as ${r}`);
  refresh();
  return ok(`${firstName(u.name)} is on the team as ${r}`);
}

/** A note in the project's conversation, from someone who runs the project or from a client who follows it. A client's note
 *  reaches the project's leads in their inbox. */
export async function postProjectNote(projectId: number, body: string): Promise<ActionResult> {
  const text = str(body);
  if (!text) return fail('Write a message first.');
  if (text.length > 2000) return fail('Keep it under 2,000 characters.');
  const id = Number(projectId);
  const staff = await getMe();
  if (staff) {
    const run = await runProject(id);
    if (typeof run === 'string') return fail(run);
    const { error } = await db().from('project_notes').insert({ project_id: run.p.id, author_id: run.m.id, body: text });
    if (error) return fail(modText(error));
    await audit(run.m, 'project.note', `${run.p.name}: wrote to the client`);
    refresh();
    return ok('Message sent');
  }
  const c = await getClient();
  if (!c) return fail('Please sign in again.');
  const { data: link, error: e } = await db().from('client_projects').select('project:projects(id, name)').eq('client_id', c.id).eq('project_id', id).maybeSingle();
  if (e) return fail(clientText(e));
  const p = (link as unknown as { project: { id: number; name: string } | null } | null)?.project;
  if (!p) return fail('Project not found.');
  const { error } = await db().from('project_notes').insert({ project_id: p.id, client_id: c.id, body: text });
  if (error) return fail(modText(error));
  const { data: leads } = await db().from('lead_projects').select('lead_id').eq('project_id', p.id);
  await Promise.all((leads ?? []).map((l) => db().from('messages').insert({ to_id: l.lead_id, from_id: null, kind: 'note', body: `${c.name} (${c.company}) on ${p.name}: ${text}`.slice(0, 1000) })));
  await auditClient(c, 'client.note', `wrote on ${p.name}`);
  refresh();
  return ok('Message sent. The team will reply here.');
}

/** A client signs off a module that is in testing: it is done, the conversation records it and the leads hear about it. */
export async function approveModule(id: number): Promise<ActionResult> {
  const c = await getClient();
  if (!c) return fail('Please sign in again.');
  const { data: mod, error: e } = await db().from('project_modules').select('id, project_id, name, status, project:projects(name)').eq('id', Number(id)).maybeSingle();
  if (e) return fail(modText(e));
  const m = mod as unknown as { id: number; project_id: number; name: string; status: string; project: { name: string } | null } | null;
  if (!m) return fail('Module not found.');
  const { data: link } = await db().from('client_projects').select('id').eq('client_id', c.id).eq('project_id', m.project_id).maybeSingle();
  if (!link) return fail('Module not found.');
  if (m.status !== 'testing') return fail('Only a module in testing can be approved.');
  const { data: done, error } = await db().from('project_modules').update({ status: 'done', progress: 100, updated_at: new Date().toISOString() })
    .eq('id', m.id).eq('status', 'testing').select('id');
  if (error) return fail(modText(error));
  if (!done?.length) return fail('This module has already changed. Reload to see it.');
  await db().from('project_notes').insert({ project_id: m.project_id, client_id: c.id, body: `Approved “${m.name}”. It’s done.` });
  const { data: leads } = await db().from('lead_projects').select('lead_id').eq('project_id', m.project_id);
  await Promise.all((leads ?? []).map((l) => db().from('messages').insert({ to_id: l.lead_id, from_id: null, kind: 'note', body: `${c.name} (${c.company}) approved “${m.name}” on ${m.project?.name ?? 'their project'}.`.slice(0, 1000) })));
  await auditClient(c, 'client.approve', `approved “${m.name}” on ${m.project?.name ?? 'a project'}`);
  refresh();
  return ok(`${m.name} approved. Thank you!`);
}

/* ---------------- business development pipeline ---------------- */
// BD members add deals and work their own; BD leads, the CEO and the super admin work every deal.
// Tables come with migration 20261215000000_bd_pipeline.sql.
const bdText = (e: DbErr) => (e.code === 'PGRST205' || e.code === '42P01' ? 'The pipeline is not set up yet. Run the latest database migration.' : e.message);
type DealInput = { company?: string; contact?: string | null; need?: string | null; stage?: string; value?: number | string | null; ownerId?: string | null;
  nextStep?: string | null; followUpOn?: string | null; lostReason?: string | null };
type DealHead = { id: number; company: string; stage: string; owner_id: string | null; created_by: string | null; project_id: number | null; value: number | null };

/** The caller, if they may use the pipeline, and whether they may work every deal. */
async function bdActor() {
  const m = await getMe();
  if (!m) return null;
  const boss = m.role === 'admin' || m.role === 'superadmin';
  if (!boss && !isBd(m)) return null;
  return { m, all: boss || m.role === 'lead' };
}
const mayWork = (a: { m: Profile; all: boolean }, d: DealHead) => a.all || d.owner_id === a.m.id || d.created_by === a.m.id;
const optText = (v: unknown, max: number, what: string): string | null | Error => {
  const t = str(v);
  return t.length > max ? new Error(`Keep ${what} under ${max} characters.`) : t || null;
};

/** Checks a deal's fields; returns the row to write, or why not. */
async function dealRow(input: DealInput, creating: boolean, a: { m: Profile; all: boolean }, today: string): Promise<Record<string, unknown> | string> {
  const row: Record<string, unknown> = {};
  if (creating || input.company !== undefined) {
    const company = str(input.company);
    if (!company || company.length > NAME_MAX) return 'Enter the company (up to 80 characters).';
    row.company = company;
  }
  for (const [key, col, max, what] of [['contact', 'contact', 120, 'the contact'], ['need', 'need', 500, 'what they need'], ['nextStep', 'next_step', 200, 'the next step']] as const) {
    if (input[key] === undefined) continue;
    const t = optText(input[key], max, what);
    if (t instanceof Error) return t.message;
    row[col] = t;
  }
  if (input.value !== undefined) {
    const raw = input.value === null || input.value === '' ? null : Number(String(input.value).replace(/[,₹\s]/g, ''));
    if (raw !== null && (!Number.isInteger(raw) || raw < 0 || raw > 1e9)) return 'Enter the value in whole rupees.';
    row.value = raw;
  }
  if (input.followUpOn !== undefined) {
    if (input.followUpOn && !isDate(input.followUpOn)) return 'Pick a valid follow-up date.';
    row.follow_up_on = input.followUpOn || null;
  }
  if (input.ownerId !== undefined) {
    if (input.ownerId) {
      const u = await profileById(String(input.ownerId));
      if (!u?.active || !isBd(u)) return 'Pick someone from Business Development.';
      if (!a.all && u.id !== a.m.id) return 'Only BD leads and management can give a deal to someone else.';
    }
    row.owner_id = input.ownerId || null;
  }
  if (input.stage !== undefined) {
    if (!isDealStage(input.stage)) return 'Pick a stage.';
    row.stage = input.stage;
    if (input.stage === 'lost') {
      const why = str(input.lostReason);
      if (!why) return 'Say briefly why it was lost: it helps the next one.';
      if (why.length > 300) return 'Keep the reason under 300 characters.';
      row.lost_reason = why;
    } else row.lost_reason = null;
    row.closed_on = input.stage === 'won' || input.stage === 'lost' ? today : null;
  }
  return row;
}
async function dealById(id: unknown) {
  const { data, error } = await db().from('bd_deals').select('id, company, stage, owner_id, created_by, project_id, value').eq('id', Number(id)).maybeSingle();
  return { deal: data as DealHead | null, error };
}

export async function createDeal(input: DealInput): Promise<ActionResult> {
  const a = await bdActor();
  if (!a) return fail('Only Business Development and management use the pipeline.');
  const { today } = await getClock();
  const row = await dealRow({ stage: 'lead', ...input, ownerId: input?.ownerId === undefined ? (isBd(a.m) ? a.m.id : null) : input.ownerId }, true, a, today);
  if (typeof row === 'string') return fail(row);
  const { error } = await db().from('bd_deals').insert({ ...row, created_by: a.m.id });
  if (error) return fail(bdText(error));
  if (row.owner_id && row.owner_id !== a.m.id) await tell(String(row.owner_id), a.m.id, `${firstName(a.m.name)} gave you a new deal: ${row.company}.`);
  await audit(a.m, 'bd.deal', `Added deal “${row.company}”${row.value ? ` (${inr(Number(row.value))})` : ''}`);
  refresh();
  return ok('Deal added');
}

/** Changes a deal: its details, owner, follow-up or stage. Won or lost closes it today; moving it back reopens it. */
export async function updateDeal(id: number, patch: DealInput): Promise<ActionResult> {
  const a = await bdActor();
  if (!a) return fail('Only Business Development and management use the pipeline.');
  const { deal, error: e } = await dealById(id);
  if (e) return fail(bdText(e));
  if (!deal) return fail('Deal not found.');
  if (!mayWork(a, deal)) return fail('Only the deal’s owner, BD leads and management can change it.');
  const { today } = await getClock();
  const row = await dealRow(patch ?? {}, false, a, today);
  if (typeof row === 'string') return fail(row);
  if (row.stage === deal.stage) { delete row.stage; delete row.closed_on; if (deal.stage !== 'lost') delete row.lost_reason; }
  if (!Object.keys(row).length) return ok();
  const { error } = await db().from('bd_deals').update({ ...row, updated_at: new Date().toISOString() }).eq('id', deal.id);
  if (error) return fail(bdText(error));
  if (row.owner_id && row.owner_id !== deal.owner_id && row.owner_id !== a.m.id) await tell(String(row.owner_id), a.m.id, `${firstName(a.m.name)} gave you the deal ${deal.company}.`);
  if (row.stage) await audit(a.m, 'bd.deal', `${deal.company}: ${dealStageLabel(deal.stage as never)} → ${dealStageLabel(row.stage as never)}`);
  refresh();
  return ok(row.stage === 'won' ? `${deal.company} won. Well done!` : row.stage ? `Moved to ${dealStageLabel(row.stage as never)}` : 'Deal saved');
}

export async function deleteDeal(id: number): Promise<ActionResult> {
  const a = await bdActor();
  if (!a) return fail('Only Business Development and management use the pipeline.');
  const { deal, error: e } = await dealById(id);
  if (e) return fail(bdText(e));
  if (!deal) return fail('Deal not found.');
  if (!a.all && deal.created_by !== a.m.id) return fail('Only whoever added the deal, BD leads and management can remove it.');
  const { error } = await db().from('bd_deals').delete().eq('id', deal.id);
  if (error) return fail(bdText(error));
  await audit(a.m, 'bd.deal', `Removed deal “${deal.company}”`);
  refresh();
  return ok('Deal removed');
}

/** Logs a call, email, meeting or note on a deal. */
export async function logTouch(dealId: number, kind: string, body: string): Promise<ActionResult> {
  const a = await bdActor();
  if (!a) return fail('Only Business Development and management use the pipeline.');
  if (!isTouchKind(kind)) return fail('Pick call, email, meeting or note.');
  const text = str(body);
  if (!text || text.length > 1000) return fail('Write what happened (up to 1,000 characters).');
  const { deal, error: e } = await dealById(dealId);
  if (e) return fail(bdText(e));
  if (!deal) return fail('Deal not found.');
  if (!mayWork(a, deal)) return fail('Only the deal’s owner, BD leads and management can log on it.');
  const { error } = await db().from('bd_touches').insert({ deal_id: deal.id, author_id: a.m.id, kind, body: text });
  if (error) return fail(bdText(error));
  await db().from('bd_deals').update({ updated_at: new Date().toISOString() }).eq('id', deal.id);
  refresh();
  return ok('Logged');
}

/** Management turns a won deal into a client project (or links the project of that name), ready for the Clients tab,
 *  sprints and modules. */
export async function dealToProject(id: number): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can start projects from deals.');
  const { deal, error: e } = await dealById(id);
  if (e) return fail(bdText(e));
  if (!deal) return fail('Deal not found.');
  if (deal.stage !== 'won') return fail('Only a won deal becomes a project.');
  if (deal.project_id) return fail('This deal is already a project.');
  let projectId: number;
  const { data: p, error } = await db().from('projects').insert({ name: deal.company, kind: 'client', client: deal.company, created_by: m.id }).select('id').single();
  if (error?.code === '23505') {
    const { data: same } = await db().from('projects').select('id').ilike('name', deal.company.replace(/[%_\\]/g, (c) => `\\${c}`)).maybeSingle();
    if (!same) return fail(error.message);
    projectId = same.id;
  } else if (error) return fail(error.message);
  else projectId = p.id;
  const { error: e2 } = await db().from('bd_deals').update({ project_id: projectId, updated_at: new Date().toISOString() }).eq('id', deal.id);
  if (e2) return fail(bdText(e2));
  await audit(m, 'bd.project', `Deal “${deal.company}” became a client project`);
  refresh();
  return ok(`${deal.company} is now a client project. Give the client access on the Clients tab.`);
}


/* ---------------- the tech leads' day planner ---------------- */
// Personal: a lead only ever touches their own blocks. Not audited (it's their own diary, not a change to anyone's record).
const planText = (e: DbErr) => (e.code === 'PGRST205' || e.code === '42P01' ? 'The day planner is not set up yet. Run the latest database migration.' : e.message);
type BlockInput = { day?: string; starts?: number; ends?: number; title?: string; kind?: string; projectId?: number | null; note?: string | null };
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function planner() {
  const m = await getMe();
  return m && isTechLead(m) ? m : null;
}
/** The lead's projects, to check a block's project against. */
const myProjectIds = async (leadId: string) =>
  new Set(((await db().from('lead_projects').select('project_id').eq('lead_id', leadId)).data ?? []).map((r) => r.project_id as number));

/** The checked row, or the reason it can't be saved; also refuses a block that overlaps another on the same day. */
async function blockRow(m: Profile, input: BlockInput, self: number | null) {
  const day = str(input?.day), title = str(input?.title).replace(/\s+/g, ' '), note = str(input?.note);
  const starts = Number(input?.starts), ends = Number(input?.ends), kind = input?.kind ?? 'focus';
  if (!DAY.test(day)) return 'Pick a day.';
  if (new Date(day + 'T12:00:00Z').getUTCDay() === 0) return 'Sunday is off. Pick Monday to Saturday.';
  if (!title) return 'Give it a title, like “Review the payments module”.';
  if (title.length > 120) return 'Keep the title under 120 characters.';
  if (note.length > 500) return 'Keep the note under 500 characters.';
  if (!isBlockKind(kind)) return 'Pick what kind of time it is.';
  if (!Number.isInteger(starts) || !Number.isInteger(ends) || starts < 0 || starts > 1439 || ends > 1440) return 'Pick a start and an end time.';
  if (ends - starts < 5) return 'The end has to be at least 5 minutes after the start.';
  const projectId = input?.projectId == null ? null : Number(input.projectId);
  if (projectId !== null && !(await myProjectIds(m.id)).has(projectId)) return 'That project is not one of yours.';
  let clash = db().from('plan_blocks').select('title, starts, ends').eq('owner_id', m.id).eq('day', day).lt('starts', ends).gt('ends', starts).limit(1);
  if (self) clash = clash.neq('id', self);
  const { data: hit, error } = await clash;
  if (error) return planText(error);
  if (hit?.length) return `That overlaps “${hit[0].title}” (${minText(hit[0].starts)} – ${minText(hit[0].ends)}). Move one of them.`;
  return { day, starts, ends, title, kind, project_id: projectId, note: note || null };
}

export async function addBlock(input: BlockInput): Promise<ActionResult> {
  const m = await planner();
  if (!m) return fail('The day planner is for team leads.');
  const row = await blockRow(m, input, null);
  if (typeof row === 'string') return fail(row);
  const { error } = await db().from('plan_blocks').insert({ ...row, owner_id: m.id });
  if (error) return fail(planText(error));
  refresh();
  return ok(`Planned “${row.title}”.`);
}

export async function updateBlock(id: number, input: BlockInput): Promise<ActionResult> {
  const m = await planner();
  if (!m) return fail('The day planner is for team leads.');
  if (!Number.isInteger(id)) return fail('That block is gone.');
  const row = await blockRow(m, input, id);
  if (typeof row === 'string') return fail(row);
  const { data, error } = await db().from('plan_blocks').update(row).eq('id', id).eq('owner_id', m.id).select('id');
  if (error) return fail(planText(error));
  if (!data?.length) return fail('That block is gone. Refresh the page.');
  refresh();
  return ok('Saved.');
}

export async function tickBlock(id: number, done: boolean): Promise<ActionResult> {
  const m = await planner();
  if (!m) return fail('The day planner is for team leads.');
  const { data, error } = await db().from('plan_blocks').update({ done: !!done }).eq('id', id).eq('owner_id', m.id).select('id');
  if (error) return fail(planText(error));
  if (!data?.length) return fail('That block is gone. Refresh the page.');
  refresh();
  return ok();
}

export async function deleteBlock(id: number): Promise<ActionResult> {
  const m = await planner();
  if (!m) return fail('The day planner is for team leads.');
  const { error } = await db().from('plan_blocks').delete().eq('id', id).eq('owner_id', m.id);
  if (error) return fail(planText(error));
  refresh();
  return ok('Removed from the plan.');
}

/** Copies a planned week (Monday to Saturday) onto an empty one, day for day, every block not done yet. */
export async function copyWeek(from: string, to: string): Promise<ActionResult> {
  const m = await planner();
  if (!m) return fail('The day planner is for team leads.');
  const monday = (d: string) => DAY.test(d) && new Date(d + 'T12:00:00Z').getUTCDay() === 1;
  if (!monday(from) || !monday(to) || from === to) return fail('Pick the weeks to copy between.');
  const [{ data: src, error }, { count }] = await Promise.all([
    db().from('plan_blocks').select('day, starts, ends, title, kind, project_id, note').eq('owner_id', m.id).gte('day', from).lte('day', addDays(from, 5)),
    db().from('plan_blocks').select('id', { count: 'exact', head: true }).eq('owner_id', m.id).gte('day', to).lte('day', addDays(to, 5)),
  ]);
  if (error) return fail(planText(error));
  if (count) return fail('This week already has a plan. Add to it instead.');
  if (!src?.length) return fail('Nothing to copy from that week.');
  const shift = daysBetween(from, to) - 1; // daysBetween counts both ends
  const { error: e2 } = await db().from('plan_blocks').insert(src.map((b) => ({ ...b, day: addDays(b.day as string, shift), owner_id: m.id, done: false })));
  if (e2) return fail(planText(e2));
  refresh();
  return ok(`Copied ${src.length} block${src.length === 1 ? '' : 's'} into this week.`);
}
