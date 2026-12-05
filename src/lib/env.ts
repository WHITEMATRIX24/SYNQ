// Supabase settings. Accepts both the new key names (publishable/secret) and the legacy ones (anon/service_role).
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const SUPABASE_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const SUPABASE_SECRET_KEY = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLIC_KEY && SUPABASE_SECRET_KEY);

// People sign in with a username; Supabase Auth needs an email, so each username maps to a private address
// that never receives mail. Changing this after accounts exist breaks their sign-in.
export const LOGIN_EMAIL_DOMAIN = process.env.AUTH_EMAIL_DOMAIN || 'synq.internal';
export const usernameToEmail = (username: string) => `${username.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;
