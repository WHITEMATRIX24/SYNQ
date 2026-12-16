// Read-only: node --env-file=.env.local scripts/check-backend.mjs
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !secret) throw new Error('Supabase is not configured.');
const db = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, options) => fetch(input, { ...options, signal: AbortSignal.timeout(20000) }) } });
const directory = new URL('../supabase/migrations/', import.meta.url);
const tables = new Set();
for (const name of await readdir(directory)) {
  if (!name.endsWith('.sql')) continue;
  const sql = await readFile(new URL(name, directory), 'utf8');
  for (const match of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_]+)/gi)) tables.add(match[1]);
}
if (!tables.size) throw new Error(`No database tables found under ${fileURLToPath(directory)}`);
const checks = [];
const names = [...tables].sort();
for (let start = 0; start < names.length; start += 5) {
  checks.push(...await Promise.all(names.slice(start, start + 5).map(async (table) => {
    const { error } = await db.from(table).select('*', { head: true }).limit(1);
    return { table, ready: !error, ...(error ? { code: error.code || 'connection_failed' } : {}) };
  })));
}
const clock = await db.rpc('company_clock');
const failed = checks.filter((c) => !c.ready);
console.log(JSON.stringify({ tablesChecked: checks.length, tablesReady: checks.length - failed.length, failed, companyClockReady: !clock.error }, null, 2));
process.exitCode = failed.length || clock.error ? 1 : 0;
