// Public, data-free health check. Ping it daily (any free uptime monitor) so a free Supabase project
// never auto-pauses over a long holiday; it also tells you the app can reach the database.
import { adminClient } from '@/lib/supabase';
import { isConfigured } from '@/lib/env';

export async function GET() {
  if (!isConfigured) return Response.json({ ok: false, reason: 'not configured' }, { status: 503 });
  const { error } = await adminClient().rpc('company_clock');
  return Response.json({ ok: !error }, { status: error ? 503 : 200, headers: { 'Cache-Control': 'no-store' } });
}
