import type { MetadataRoute } from 'next';

// Home-screen app: always opens at "/", the static launch page, so the splash shows at once.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Synq', short_name: 'Synq', start_url: '/', display: 'standalone',
    background_color: '#e6e6e9', theme_color: '#e6e6e9',
    icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
