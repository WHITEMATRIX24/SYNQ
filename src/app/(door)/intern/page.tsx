import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getMe, homeFor } from '@/lib/session';

export const metadata: Metadata = { title: 'Intern sign in' };

export default async function InternLoginPage() {
  const me = await getMe();
  if (me) redirect(homeFor(me.role));
  return null; // the sign-in screen is the shared (door) layout
}
