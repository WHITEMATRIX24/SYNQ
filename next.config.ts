import type { NextConfig } from "next";

// Every page is per-user, live data, so nothing here benefits from Cache Components.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // A tab opened in the last 30 s comes back instantly from the phone's memory; any change made in the app clears it (refresh in actions.ts).
  experimental: { staleTimes: { dynamic: 30 } },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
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
