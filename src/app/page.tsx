import { OpenApp } from '@/components/client';

// Static: the CDN serves it instantly, so opening the app paints the splash at once; OpenApp then loads the real page.
export default function Home() {
  return <OpenApp />;
}
