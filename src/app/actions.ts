'use server';
// Every exported function here is a public endpoint: each one re-checks who is calling and validates input.
import { redirect } from 'next/navigation';
import { refresh } from 'next/cache';
import { adminClient, passwordCheckClient, userClient } from '@/lib/supabase';
import { getClock, getMe, homeFor } from '@/lib/session';
import { leadTeam, profileById, teamById } from '@/lib/data';
import { divisionShort, isDate, isDivision, isMemberRole, isWorkerRole } from '@/lib/format';
import { usernameToEmail } from '@/lib/env';
import type { ActionResult, Division, Profile, Role } from '@/lib/types';

const ok = (message?: string): ActionResult => ({ ok: true, message });
const fail = (error: string): ActionResult => ({ ok: false, error });
const db = () => adminClient();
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
  const t = new Date(action === 'in' ? data.punch_in : data.punch_out).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  return ok(action === 'in' ? `Punched in at ${t}. Have a great day!` : `Punched out at ${t}.`);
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
  if (!text || text.length > 500) return fail('A task must be between 1 and 500 characters.');
  const { error } = await db().from('tasks').insert({ user_id: target.id, date, title: text, created_by: m.id });
  if (error) return fail(error.message);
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
