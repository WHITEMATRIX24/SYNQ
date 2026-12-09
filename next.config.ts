import type { NextConfig } from "next";

// What the browser may load. Pages talk only to Synq itself (the server reaches Supabase); the one outside source is
// profile pictures in Supabase storage. Inline script/style stay allowed for the theme script, Next's hydration and
// React style props; dev adds eval and the hot-reload socket.
const dev = process.env.NODE_ENV !== 'production';
const storage = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin : 'https://*.supabase.co';
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: ${storage}`,
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws: wss:' : ''}`,
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(dev ? [] : ['upgrade-insecure-requests']),
].join('; ');

// Every page is per-user, live data, so nothing here benefits from Cache Components.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // A page opened in the last 30 s comes back instantly from the phone's memory; the tab bar's pages, loaded ahead
  // (prefetch in shell-nav.tsx), stay for 2 min so data is never older than that. Any change made in the app clears both (refresh in actions.ts).
  experimental: { staleTimes: { dynamic: 30, static: 120 } },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: csp },
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
        { key: 'X-Frame-Options', value: 'DENY' }, // no clickjacking of the punch button
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
      ],
    }];
  },
};

export default nextConfig;
