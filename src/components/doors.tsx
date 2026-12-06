'use client';
// The Team and Intern doors share one sign-in frame (see app/(door)/layout.tsx). Only what differs follows the URL,
// so switching doors slides the pill and swaps the greeting while the card, fields and backdrop stay put.
import { Fragment, ViewTransition } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LoginForm } from './client';

const DOORS = {
  main: { href: '/login', label: 'Team', title: 'Welcome to Synq', sub: "Sign in to punch in, log the day's work and see your ratings." },
  intern: { href: '/intern', label: 'Intern', title: 'Synq for interns', sub: 'Punch in, log what you learned and built today, and see feedback from your lead.' },
} as const;
const useDoor = () => (usePathname() === '/intern' ? 'intern' : 'main');

export function DoorHero() {
  const area = useDoor();
  // keyed: the new greeting rises in with the same motion as first paint
  return <Fragment key={area}><h1>{DOORS[area].title}</h1><p className="muted">{DOORS[area].sub}</p></Fragment>;
}

export function DoorSheet() {
  const area = useDoor();
  return (
    <>
      <nav className="seg door" aria-label="Sign in as">
        {(['main', 'intern'] as const).map((a) => (
          <Link key={a} href={DOORS[a].href} prefetch className={area === a ? 'on' : undefined} aria-current={area === a ? 'page' : undefined} replace scroll={false}>
            {/* one named pill: switching doors slides it across */}
            {area === a && <ViewTransition name="door-pill" share="pill-morph" default="none"><span className="seg-pill" aria-hidden="true" /></ViewTransition>}
            <span className="seg-text">{DOORS[a].label}</span>
          </Link>
        ))}
      </nav>
      <LoginForm area={area} />
      <p className="muted sm auth-help">Forgot your password? Ask the super admin to reset&nbsp;it.</p>
    </>
  );
}
