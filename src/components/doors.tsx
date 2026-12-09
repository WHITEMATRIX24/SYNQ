'use client';
// The Team, Intern and Client doors share one sign-in frame (see app/(door)/layout.tsx). Only what differs follows the URL,
// so switching doors slides the pill and swaps the greeting while the card, fields and backdrop stay put.
import { Fragment, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LoginForm } from './client';

const DOORS = {
  main: { href: '/login', label: 'Team', help: 'the super admin',
    title: 'Welcome to Synq', sub: "Sign in to punch in, log the day's work and see your ratings." },
  intern: { href: '/intern', label: 'Intern', help: 'the super admin',
    title: 'Synq for interns', sub: 'Punch in, log what you learned and built today, and see feedback from your lead.' },
  client: { href: '/login/client', label: 'Client', help: 'your White Matrix contact',
    title: 'Client portal', sub: 'Follow your projects with White Matrix. Sign in with the account you were given.' },
} as const;
type Door = keyof typeof DOORS;
const ORDER: Door[] = ['main', 'intern', 'client'];
const useDoor = (): Door => {
  const path = usePathname();
  return path === '/intern' ? 'intern' : path === '/login/client' ? 'client' : 'main';
};

export function DoorHero() {
  const area = useDoor();
  // keyed: the new greeting rises in with the same motion as first paint
  return <Fragment key={area}><h1>{DOORS[area].title}</h1><p className="muted">{DOORS[area].sub}</p></Fragment>;
}

/** Team · Intern · Client. The pill moves the moment it is tapped (not when the page arrives): its leading edge runs
 *  ahead and the trailing edge follows, so it stretches toward the choice and settles there. */
function DoorSwitch({ route }: { route: Door }) {
  const [shown, setShown] = useState(route);
  const [seen, setSeen] = useState(route);
  const [dir, setDir] = useState<'left' | 'right' | undefined>(); // unset on first paint: no slide on arrival
  const go = (to: Door) => {
    if (to === shown) return;
    setDir(ORDER.indexOf(to) > ORDER.indexOf(shown) ? 'right' : 'left');
    setShown(to);
  };
  if (route !== seen) { setSeen(route); go(route); } // back and forward buttons move it too
  return (
    <nav className="door-seg" aria-label="Sign in as" data-dir={dir} style={{ '--a': ORDER.indexOf(shown) } as CSSProperties}>
      <span className="door-pill" aria-hidden="true" />
      {ORDER.map((a) => (
        <Link key={a} href={DOORS[a].href} prefetch replace scroll={false} onClick={() => go(a)}
          className={shown === a ? 'on' : undefined} aria-current={route === a ? 'page' : undefined}>
          {DOORS[a].label}
        </Link>
      ))}
    </nav>
  );
}

export function DoorSheet() {
  const area = useDoor();
  return (
    <>
      <DoorSwitch route={area} />
      <LoginForm area={area} />
      <p className="muted sm auth-help">Forgot your password? Ask {DOORS[area].help} to reset&nbsp;it.</p>
    </>
  );
}
