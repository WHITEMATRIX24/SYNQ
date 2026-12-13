import type { MetadataRoute } from 'next';

// Home-screen app: always opens at "/", the static launch page, so the splash shows at once.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/', name: 'Synq by White Matrix', short_name: 'Synq', start_url: '/', scope: '/',
    description: 'Attendance, daily tasks, leave, planning and incentive sprints for the White Matrix team.',
    display: 'standalone', display_override: ['standalone', 'minimal-ui'], orientation: 'portrait',
    background_color: '#e6e6e9', theme_color: '#e6e6e9', categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/monochrome-512.png', sizes: '512x512', type: 'image/png', purpose: 'monochrome' }, // Android's themed icons recolour this
      { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
    ],
  };
}
