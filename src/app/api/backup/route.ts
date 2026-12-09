// Full JSON backup of every Synq table, for the super admin only.
// The free Supabase plan has no downloadable backups, so download this regularly (e.g. weekly).
import { getMe } from '@/lib/session';
import { adminClient } from '@/lib/supabase';

const TABLES = ['profiles', 'teams', 'attendance', 'tasks', 'messages', 'audit', 'projects', 'lead_projects', 'sprints', 'sprint_targets', 'holidays', 'leave_requests', 'corrections', 'clients', 'client_projects', 'client_requests'] as const;

async function dump(table: string) {
  const rows: unknown[] = [];
  for (let from = 0; ; from += 1000) { // Supabase returns at most 1000 rows per request
    const { data, error } = await adminClient().from(table).select('*').order(table === 'holidays' ? 'day' : 'id').range(from, from + 999);
    if (error?.code === 'PGRST205' || error?.code === '42P01') return null; // its migration hasn't been run yet
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) return rows;
  }
}

export async function GET() {
  const me = await getMe();
  if (!me || me.role !== 'superadmin') return new Response('Forbidden', { status: 403 });
  try {
    const out: Record<string, unknown> = { app: 'synq', exported_at: new Date().toISOString() };
    for (const t of TABLES) out[t] = await dump(t);
    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(out), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="synq-backup-${stamp}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return new Response(`Backup failed: ${(e as Error).message}`, { status: 500 });
  }
}
