'use server';
// Every exported function here is a public endpoint: each one re-checks who is calling and validates input.
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { adminClient, passwordCheckClient, userClient } from '@/lib/supabase';
import { getClock, getMe, homeFor } from '@/lib/session';
import { leadTeam, profileById, teamById } from '@/lib/data';
import {
  MILESTONES, PROJECT_KINDS, SPRINT_CAP, TRAINEE_KPIS, addDays, divisionShort, firstName, fmtDateShort, fmtTime, inr, isDate, isDivision, isLeaveKind,
  isMemberRole, isTime, isWorkerRole, kindLabel, leaveLabel, sprintAfter, sprintName, sprintOf, sprintRange, zonedIso,
} from '@/lib/format';
import { usernameToEmail } from '@/lib/env';
import type { ActionResult, Division, LeaveKind, Milestone, Profile, Project, ProjectKind, RequestStatus, Role, SprintStatus, TraineeKpi } from '@/lib/types';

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
export async function signIn(area: 'main' | 'admin' | 'intern', _prev: unknown, form: FormData): Promise<ActionResult> {
  const username = str(form.get('username')).toLowerCase();
  const password = typeof form.get('password') === 'string' ? (form.get('password') as string) : '';
  if (!username || !password) return fail('Enter your username and password.');
  const sb = await userClient();
  const { data, error } = await sb.auth.signInWithPassword({ email: usernameToEmail(username), password });
  if (error || !data.user) return fail(error?.status === 429 ? 'Too many attempts. Try again in a few minutes.' : 'Incorrect username or password.');
  const profile = await profileById(data.user.id);
  // Each door lets in its own people: /admin the super admin, /intern interns, /login everyone else.
  const door = profile?.role === 'superadmin' ? 'admin' : profile?.role === 'intern' ? 'intern' : 'main';
  if (!profile || !profile.active || door !== area) {
    await sb.auth.signOut();
    if (profile?.active && door === 'intern') return fail('Interns sign in on the intern page: go to /intern.');
    if (profile?.active && area === 'intern' && door === 'main') return fail('This page is for interns. Sign in at /login.');
    return fail(profile && !profile.active ? 'This account has been deactivated.' : 'Incorrect username or password.');
  }
  redirect(homeFor(profile.role));
}

export async function signOut() {
  const m = await getMe();
  const sb = await userClient();
  await sb.auth.signOut();
  redirect(m?.role === 'superadmin' ? '/admin' : m?.role === 'intern' ? '/intern' : '/login'); // back to their own door
}

export async function changePassword(current: string, next: string): Promise<ActionResult> {
  const m = await me();
  if (!m) return fail('Please sign in again.');
  if (typeof next !== 'string' || next.length < 8) return fail('New password must be at least 8 characters.');
  const check = await passwordCheckClient().auth.signInWithPassword({ email: usernameToEmail(m.username), password: String(current) });
  if (check.error) return fail('Your current password is incorrect.');
  const { error } = await db().auth.admin.updateUserById(m.id, { password: next });
  if (error) return fail(error.message);
  await audit(m, 'password.change', 'Changed own password');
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
  return ok(action === 'in' ? (second ? `Punched in again at ${t}.` : `Punched in at ${t}. Have a great day!`) : `Punched out at ${t}.`);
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
const span = (a: string, b: string) => (a === b ? fmtDateShort(a) : `${fmtDateShort(a)} – ${fmtDateShort(b)}`);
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
  const { data: clash, error: e } = await db().from('leave_requests').select('starts_on, ends_on, kind').eq('user_id', m.id)
    .in('status', ['pending', 'approved']).lte('starts_on', to).gte('ends_on', from).limit(1);
  if (e) return fail(leaveText(e));
  if (clash?.length) return fail(`You already have ${leaveLabel(clash[0].kind).toLowerCase()} for ${span(clash[0].starts_on, clash[0].ends_on)}. Cancel it first to change it.`);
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
  const { data: r, error: e } = await db().from('leave_requests').select('id, kind, starts_on, ends_on, status').eq('id', Number(id)).eq('user_id', m.id).maybeSingle();
  if (e) return fail(leaveText(e));
  if (!r) return fail('Request not found.');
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

export async function addHoliday(day: string, name: string): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can set holidays.');
  const text = str(name);
  if (!isDate(day)) return fail('Pick a date.');
  if (!text || text.length > 80) return fail('Name the holiday (up to 80 characters).');
  const { error } = await db().from('holidays').insert({ day, name: text, created_by: m.id });
  if (error) return fail(error.code === '23505' ? `${fmtDateShort(day)} is already a holiday.` : leaveText(error));
  await audit(m, 'holiday.add', `${text} · ${fmtDateShort(day)} ${day.slice(0, 4)}`);
  refresh();
  return ok(`${text} added`);
}

export async function removeHoliday(day: string): Promise<ActionResult> {
  const m = await me('admin', 'superadmin');
  if (!m) return fail('Only the CEO or the super admin can set holidays.');
  const { data, error } = await db().from('holidays').delete().eq('day', String(day)).select('name');
  if (error) return fail(leaveText(error));
  if (!data?.length) return fail('Holiday not found.');
  await audit(m, 'holiday.remove', `${data[0].name} · ${fmtDateShort(String(day))} ${String(day).slice(0, 4)}`);
  refresh();
  return ok('Holiday removed');
}

type AttRow = { id: number; date: string; punch_in: string; punch_out: string | null; punch_in_2: string | null; punch_out_2: string | null };
/** The shift a correction would close on a day's record, or null when nothing is open. */
const openShift = (a: AttRow) =>
  !a.punch_out ? { col: 'punch_out' as const, start: a.punch_in } : a.punch_in_2 && !a.punch_out_2 ? { col: 'punch_out_2' as const, start: a.punch_in_2 } : null;
const SHIFT_MAX = 16 * 36e5;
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
    if (Date.now() - Date.parse(open.start) < SHIFT_MAX && date === today) return fail('You are still punched in. Use Punch out at the top.');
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
