import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { SUPABASE_PUBLIC_KEY, SUPABASE_URL, isConfigured } from '@/lib/env';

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
  // streams (a redirect from inside a streamed page only lands after a flash). /admin is a door itself; client pages go to the Client door.
  const path = request.nextUrl.pathname;
  if (!data?.claims && APP_PAGE.test(path)) {
    const url = request.nextUrl.clone();
    url.pathname = path.startsWith('/admin') ? '/admin' : path === '/client' || path.startsWith('/client/') ? '/login/client' : '/login';
    url.search = '';
    const to = NextResponse.redirect(url);
    response.cookies.getAll().forEach((c) => to.cookies.set(c)); // keep any session cookie changes
    return to;
  }
  return response;
}

const APP_PAGE = /^\/(dashboard|today|team|plan|history|people|report|leave|calendar|sprints?|projects|pipeline|clients|admin\/.+|client(?:\/.+)?)(\/|$)/;

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$|manifest\\.webmanifest$).+)'], // .+ skips "/": the static launch page goes straight from the CDN
};
