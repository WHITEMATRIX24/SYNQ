import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { isConfigured } from './env';
import { adminClient, userClient } from './supabase';
import type { Clock, Profile, Role } from './types';

export const homeFor = (r: Role) => ({ superadmin: '/admin', admin: '/dashboard', lead: '/team', employee: '/today', intern: '/today' })[r];

/** The signed-in, active person, or null. Cached for the rest of the request. */
export const getMe = cache(async (): Promise<Profile | null> => {
  if (!isConfigured) return null;
  const sb = await userClient();
  const { data } = await sb.auth.getClaims();
  const id = data?.claims?.sub;
  if (!id) return null;
  getClock().catch(() => {}); // every signed-in page needs the clock next: fetch it alongside the profile
  const { data: p, error } = await adminClient()
    .from('profiles').select('id, username, name, role, division, team_id, active, avatar_url').eq('id', id).maybeSingle();
  if (error) throw new Error(`Could not load your profile: ${error.message}`);
  return p && p.active ? (p as Profile) : null;
});

/** "Today" and the timezone come from the database, so punches, pages and reports always agree. */
export const getClock = cache(async (): Promise<Clock> => {
  const { data, error } = await adminClient().rpc('company_clock'); // one round trip
  if (error) throw new Error(`Database not ready: ${error.message}. Did you run every file in supabase/migrations/ (or supabase/setup-all.sql)?`);
  return data as Clock;
});

/** Use at the top of every page: sends people who don't belong to the right place. */
export async function requireRole(...roles: Role[]): Promise<Profile> {
  const me = await getMe(); // also starts the clock
  if (!me) redirect(roles.length === 1 && roles[0] === 'superadmin' ? '/admin' : '/login');
  if (!roles.includes(me.role)) redirect(homeFor(me.role));
  return me;
}
