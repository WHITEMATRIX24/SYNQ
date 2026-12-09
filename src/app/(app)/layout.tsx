import { getClient, getMe } from '@/lib/session';
import { Shell } from '@/components/shell';
import { ClientShell } from '@/components/client-portal';

// Every signed-in page shares one frame: the sidebar and top bar stay put while the content below them changes,
// so a click swaps only the content (with loading.tsx's skeleton while it loads). A client gets the same frame with
// the portal's tabs. Signed out, pages render bare: each page's requireRole() or requireClient() sends people to the
// right door, and /admin and /client show their own sign-in.
export default async function AppLayout({ children }: LayoutProps<'/'>) {
  const me = await getMe();
  if (me) return <Shell me={me}>{children}</Shell>;
  const client = await getClient(); // asks the database only when someone is signed in without a staff profile
  return client ? <ClientShell client={client}>{children}</ClientShell> : children;
}
