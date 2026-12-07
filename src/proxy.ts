import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { homeFor } from '@/lib/session';
import { SUPABASE_PUBLIC_KEY, SUPABASE_SECRET_KEY, SUPABASE_URL, isConfigured } from '@/lib/env';

// Keeps the Supabase session cookie fresh on every navigation.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  if (!isConfigured) return response;
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  const { data } = await supabase.auth.getClaims();
  // Signed out on an app page: straight to its door with a real redirect, before the page's loading skeleton
  // streams (a redirect from inside a streamed page only lands after a flash). /admin itself is a door.
  const path = request.nextUrl.pathname;
  // Opening the app at "/": send people straight to their home page from here, so the first HTML they get is the page.
  const home = path === '/' ? await homeOf(data?.claims?.sub) : null;
  if (home || (!data?.claims && APP_PAGE.test(path))) {
    const url = request.nextUrl.clone();
    url.pathname = home ?? (path.startsWith('/admin') ? '/admin' : '/login');
    url.search = '';
    const to = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => to.cookies.set(c)); // keep any session cookie changes
    return to;
  }
  return response;
}

async function homeOf(id?: string) {
  if (!id) return '/login';
  const { data } = await createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false } })
    .from('profiles').select('role, active').eq('id', id).maybeSingle();
  return data?.active ? homeFor(data.role) ?? null : '/login'; // unknown: let the page decide
}

const APP_PAGE = /^\/(dashboard|today|team|history|people|report|sprints?|admin\/.+)(\/|$)/;

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
