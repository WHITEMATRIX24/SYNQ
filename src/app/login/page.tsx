import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getMe, homeFor } from '@/lib/session';
import { AuthScreen } from '@/components/setup';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  const me = await getMe();
  if (me) redirect(homeFor(me.role));
  return <AuthScreen title="Welcome to Synq" sub="Sign in to punch in, log the day's work and see your ratings." area="main" />;
}
