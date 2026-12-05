import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient as createPlainClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLIC_KEY, SUPABASE_SECRET_KEY, SUPABASE_URL } from './env';

/** Acts as the signed-in user (their session cookie). Used for auth and the punch() function. */
export async function userClient() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Server Components can't write cookies; the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** Bypasses RLS. Server-only: every caller must check the user's role first. */
// shortcut: untyped (no generated DB types), so column names are checked at runtime only; run `supabase gen types` to tighten.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, 'public', any>;
let adminSingleton: Db | null = null;
export function adminClient(): Db {
  adminSingleton ??= createPlainClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminSingleton;
}

/** A throwaway client for checking a password without touching the current session. */
export function passwordCheckClient() {
  return createPlainClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}
