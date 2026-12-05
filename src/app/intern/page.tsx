import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getMe, homeFor } from '@/lib/session';
import { AuthScreen } from '@/components/setup';

export const metadata: Metadata = { title: 'Intern sign in' };

export default async function InternLoginPage() {
  const me = await getMe();
  if (me) redirect(homeFor(me.role));
  return <AuthScreen title="Synq for interns" sub="Punch in, log what you learned and built today, and see feedback from your lead." area="intern" />;
}
