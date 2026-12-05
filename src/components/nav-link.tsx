'use client';
// A Link that marks itself while its page is loading; CSS turns that into the top progress bar and a pulse on the link.
import Link, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';

function Pending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="link-pending" aria-hidden="true" /> : null;
}

export function NavLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<Pending /></Link>;
}
