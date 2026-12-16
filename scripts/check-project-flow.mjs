// Integration check against a running app. Creates and removes its own isolated fixtures.
// node --env-file=.env.local scripts/check-project-flow.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';

const base = process.env.SYNQ_TEST_BASE_URL || 'http://localhost:3000';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publicKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const db = createClient(url, process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const suffix = randomBytes(4).toString('hex');
const password = randomBytes(20).toString('base64url');
const created = { users: [], sessions: [], projectId: null, teamId: null };
async function query(request) { const result = await request; if (result.error) throw new Error(result.error.message); return result.data; }
async function makeUser(kind) {
  const username = `check.${suffix}.${kind}`;
  const email = `${username}@${process.env.AUTH_EMAIL_DOMAIN || 'synq.internal'}`;
  const result = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (result.error) throw new Error(result.error.message);
  const id = result.data.user.id;
  created.users.push(id);
  return { id, username, email };
}
async function session(user) {
  const jar = new Map();
  const auth = createServerClient(url, publicKey, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (cookies) => cookies.forEach((c) => jar.set(c.name, c.value)) } });
  const result = await auth.auth.signInWithPassword({ email: user.email, password });
  if (result.error) throw new Error(result.error.message);
  created.sessions.push(auth);
  return () => [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
}
async function page(path, cookie) {
  const result = await fetch(base + path, { headers: { Cookie: cookie() }, redirect: 'manual', signal: AbortSignal.timeout(60000) });
  return { status: result.status, html: await result.text() };
}
async function action(name, args, cookie) {
  const manifest = JSON.parse(await readFile(new URL('../.next/dev/server/server-reference-manifest.json', import.meta.url), 'utf8'));
  const entry = Object.entries(manifest.node).find(([, value]) => value.exportedName === name);
  assert.ok(entry, `Server action ${name} was compiled`);
  const result = await fetch(`${base}/projects/${created.projectId}`, { method: 'POST', headers: { Cookie: cookie(), Origin: base, 'Next-Action': entry[0], Accept: 'text/x-component', 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(args), redirect: 'manual', signal: AbortSignal.timeout(60000) });
  const body = await result.text();
  for (const line of body.split('\n')) {
    const match = line.match(/^[0-9a-f]+:(\{.*\})$/i);
    if (!match) continue;
    try { const value = JSON.parse(match[1]); if (typeof value.ok === 'boolean') return value; } catch { /* other RSC data */ }
  }
  throw new Error(`No action result for ${name}; HTTP ${result.status}`);
}

try {
  const clock = await query(db.rpc('company_clock'));
  const lead = await makeUser('lead');
  await query(db.from('profiles').insert({ id: lead.id, username: lead.username, name: 'Temporary workflow lead', role: 'lead', division: 'tech' }));
  const team = await query(db.from('teams').insert({ name: `Workflow check ${suffix}`, division: 'tech', lead_id: lead.id }).select('id').single());
  created.teamId = team.id;
  const member = await makeUser('member');
  await query(db.from('profiles').insert({ id: member.id, username: member.username, name: 'Temporary workflow member', role: 'employee', division: 'tech', team_id: team.id }));
  const client = await makeUser('client');
  await query(db.from('clients').insert({ id: client.id, username: client.username, name: 'Temporary workflow client', company: `Workflow check ${suffix}` }));
  const project = await query(db.from('projects').insert({ name: `Workflow check ${suffix}`, kind: 'client', created_by: lead.id }).select('id').single());
  created.projectId = project.id;
  await query(db.from('lead_projects').insert({ lead_id: lead.id, project_id: project.id }));
  await query(db.from('client_projects').insert({ client_id: client.id, project_id: project.id }));
  await query(db.from('project_modules').insert({ project_id: project.id, name: 'Phase 1 - Workflow check', created_by: lead.id }));
  const [leadCookie, memberCookie, clientCookie] = await Promise.all([session(lead), session(member), session(client)]);
  const route = `/projects/${project.id}`;
  assert.equal((await page(route, leadCookie)).status, 200);
  const memberPage = await page(route, memberCookie);
  assert.equal(memberPage.status, 200);
  assert.ok(memberPage.html.includes('Record work'));
  const emptyClient = await page(`/client/projects/${project.id}`, clientCookie);
  assert.equal(emptyClient.status, 200);
  assert.equal(emptyClient.html.includes('<h2>Work progress</h2>'), false);
  console.log('PASS: role-specific workspaces and empty client view');

  const yesterday = new Date(Date.parse(clock.today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const added = await action('addModule', [project.id, { name: 'Workflow task', details: 'Phase 1: Integration check', ownerId: member.id, dueOn: yesterday }], leadCookie);
  assert.equal(added.ok, true, added.error);
  const task = await query(db.from('project_modules').select('id,owner_id').eq('project_id', project.id).eq('name', 'Workflow task').single());
  assert.equal(task.owner_id, member.id);
  const memberMessages = await query(db.from('messages').select('body').eq('to_id', member.id));
  assert.ok(memberMessages.some((m) => m.body.includes('Workflow task')));
  const clientAssigned = await page(`/client/projects/${project.id}`, clientCookie);
  assert.ok(clientAssigned.html.includes('Workflow task'));
  assert.ok(clientAssigned.html.includes('<h2>Work progress</h2>'));
  console.log('PASS: assignment persists, member is notified, client sees team task');

  assert.equal((await action('checkTeamProgressAlerts', [], leadCookie)).ok, true);
  assert.equal((await action('checkTeamProgressAlerts', [], leadCookie)).ok, true);
  const digests = await query(db.from('messages').select('id').eq('to_id', lead.id).like('body', `Team progress check ${clock.today}:%`));
  assert.equal(digests.length, 1, 'Repeated checks do not duplicate the daily digest');
  console.log('PASS: pending/overdue notification persists without repeating on ordinary polls');

  const saved = await action('recordProjectWork', [{ projectId: project.id, moduleId: task.id, summary: 'Completed the isolated integration check', status: 'done', progress: 100 }], memberCookie);
  assert.equal(saved.ok, true, saved.error);
  const completed = await query(db.from('project_modules').select('status,progress').eq('id', task.id).single());
  assert.deepEqual(completed, { status: 'done', progress: 100 });
  const leadMessages = await query(db.from('messages').select('body').eq('to_id', lead.id));
  assert.ok(leadMessages.some((m) => m.body.includes('recorded a work update') && m.body.includes('100%')));
  const leadPage = await page(route, leadCookie);
  assert.ok(leadPage.html.includes('Team project progress'));
  const clientDone = await page(`/client/projects/${project.id}`, clientCookie);
  assert.ok(clientDone.html.includes('100% of planned work complete'));
  console.log('PASS: member completion, lead notification, shared dashboard/client progress');

  assert.equal((await action('updateModule', [task.id, { ownerId: lead.id }], memberCookie)).ok, false);
  assert.equal((await action('addModule', [project.id, { name: 'Unauthorised task', ownerId: member.id }], clientCookie)).ok, false);
  assert.equal((await action('punch', ['in'], memberCookie)).ok, true);
  assert.equal((await action('punch', ['out'], memberCookie)).ok, true);
  const presence = await query(db.from('messages').select('body').eq('to_id', lead.id));
  assert.ok(presence.some((m) => m.body.includes('punched in')));
  assert.ok(presence.some((m) => m.body.includes('punched out')));
  console.log('PASS: assignment permissions and attendance notifications');
} finally {
  const failures = [];
  for (const auth of created.sessions) { try { await auth.auth.signOut(); } catch { /* fixtures still removed below */ } }
  if (created.projectId) { const r = await db.from('projects').delete().eq('id', created.projectId); if (r.error) failures.push('project'); }
  if (created.users.length) { const r = await db.from('audit').delete().in('actor_id', created.users); if (r.error) failures.push('audit'); }
  if (created.teamId) { const r = await db.from('teams').delete().eq('id', created.teamId); if (r.error) failures.push('team'); }
  for (const id of [...created.users].reverse()) { const r = await db.auth.admin.deleteUser(id); if (r.error) failures.push(`user ${id}`); }
  if (failures.length) throw new Error(`Fixture cleanup requires attention: ${failures.join(', ')}`);
  console.log('Temporary workflow data removed');
}
