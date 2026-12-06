import { getMe } from '@/lib/session';
import { Shell } from '@/components/shell';

// Every signed-in page shares one frame: the sidebar and top bar stay put while the content below them changes,
// so a click swaps only the content (with loading.tsx's skeleton while it loads). Signed out, pages render bare:
// each page's requireRole() sends people to the right door, and /admin shows its own sign-in.
export default async function AppLayout({ children }: LayoutProps<'/'>) {
  const me = await getMe();
  return me ? <Shell me={me}>{children}</Shell> : children;
}
