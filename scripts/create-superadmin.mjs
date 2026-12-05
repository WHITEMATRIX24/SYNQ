// Creates (or resets) the super admin account. Run once after the migration:
//   node --env-file=.env.local scripts/create-superadmin.mjs
// The super admin then signs in at /admin and creates everyone else from the app.
import { createInterface } from 'node:readline/promises';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
const domain = process.env.AUTH_EMAIL_DOMAIN || 'synq.internal';
if (!url || !secret) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY. Did you pass --env-file=.env.local?');
  process.exit(1);
}

const rl = createInterface({ input: process.stdin, output: process.stdout });
const username = ((await rl.question('Super admin username [superadmin]: ')).trim() || 'superadmin').toLowerCase();
const name = (await rl.question('Display name [Super Admin]: ')).trim() || 'Super Admin';
const password = await rl.question('Password (min 8 characters): ');
rl.close();
if (!/^[a-z0-9._-]{3,32}$/.test(username)) { console.error('Username must be 3–32 lowercase letters, numbers, dots, dashes or underscores.'); process.exit(1); }
if (password.length < 8) { console.error('Password must be at least 8 characters.'); process.exit(1); }

const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const email = `${username}@${domain}`;

const { data: existing, error: findErr } = await db.from('profiles').select('id, role').eq('username', username).maybeSingle();
if (findErr) { console.error(`Could not read profiles: ${findErr.message}\nDid you run the migration?`); process.exit(1); }

if (existing) {
  if (existing.role !== 'superadmin') { console.error(`@${username} already exists as ${existing.role}. Pick another username.`); process.exit(1); }
  const { error } = await db.auth.admin.updateUserById(existing.id, { password, ban_duration: 'none' });
  if (error) { console.error(error.message); process.exit(1); }
  await db.from('profiles').update({ name, active: true }).eq('id', existing.id);
  console.log(`Password reset for super admin @${username}. Sign in at /admin.`);
} else {
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { name } });
  if (error) { console.error(error.message); process.exit(1); }
  const { error: pErr } = await db.from('profiles').insert({ id: data.user.id, username, name, role: 'superadmin' });
  if (pErr) { await db.auth.admin.deleteUser(data.user.id); console.error(pErr.message); process.exit(1); }
  console.log(`Super admin @${username} created. Start the app and sign in at /admin.`);
}
