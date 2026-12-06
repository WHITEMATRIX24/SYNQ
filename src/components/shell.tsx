// The app frame from the reference: frosted outer frame, white icon sidebar, black circular top-bar tools.
import Link from 'next/link';
import { ViewTransition, type ReactNode } from 'react';
import { getClock } from '@/lib/session';
import { currentAttendance, openMessages } from '@/lib/data';
import { isWorkerRole, personLabel } from '@/lib/format';
import type { Profile, Role } from '@/lib/types';
import { Arrival, LiveClock, Notifier, PunchButton, Settings, ThemeToggle } from './client';
import { Avatar, Backdrop, Icon } from './views';
import { NavLink } from './nav-link';
import { PoweredBy, SynqMark } from './brand';

// `short` is the label under the icon in the phone tab bar; `label` is the desktop tooltip.
export const NAV: Record<Role, { href: string; label: string; icon: string; short?: string }[]> = {
  superadmin: [
    { href: '/admin', label: 'Overview', icon: 'grid' },
    { href: '/admin/teams', label: 'Teams', icon: 'team' },
    { href: '/admin/people', label: 'People', icon: 'users' },
    { href: '/sprints', label: 'Incentive sprints', icon: 'target', short: 'Sprints' },
    { href: '/report', label: 'Daily report', icon: 'report', short: 'Report' },
    { href: '/admin/activity', label: 'Activity log', icon: 'activity', short: 'Activity' },
  ],
  admin: [
    { href: '/dashboard', label: 'Overview', icon: 'grid' },
    { href: '/people', label: 'People & ratings', icon: 'users', short: 'People' },
    { href: '/sprints', label: 'Incentive sprints', icon: 'target', short: 'Sprints' },
    { href: '/report', label: 'Daily report', icon: 'report', short: 'Report' },
  ],
  lead: [
    { href: '/team', label: 'My team', icon: 'team', short: 'Team' },
    { href: '/sprint', label: 'Incentive sprint', icon: 'target', short: 'Sprint' },
    { href: '/history', label: 'My history', icon: 'history', short: 'History' },
  ],
  employee: [
    { href: '/today', label: 'Today', icon: 'clock' },
    { href: '/history', label: 'My history', icon: 'history', short: 'History' },
  ],  intern: [
    { href: '/today', label: 'Today', icon: 'clock' },
    { href: '/history', label: 'My history', icon: 'history', short: 'History' },
  ],
};

export async function Shell({ me, active, children }: { me: Profile; active: string; children: ReactNode }) {
  const { today, tz } = await getClock();
  const punches = isWorkerRole(me.role);
  const [att, inbox] = punches ? await Promise.all([currentAttendance(me.id, today), openMessages(me.id)]) : [null, []];
  const punchState = !att ? 'out' : att.punch_out ? 'done' : 'in';
  const watcher = me.role === 'admin' || me.role === 'superadmin';
  const searchPath = me.role === 'superadmin' ? '/admin/people' : '/people';

  return (
    <>
      <Backdrop />
      <div className="frame">
        <aside className="side">
          <Link href={NAV[me.role][0].href} className="side-brand" aria-label="Synq home">
            <span className="logo"><SynqMark size={32} /></span><span className="side-word" aria-hidden="true">synq</span>
          </Link>
          <nav className="side-nav" aria-label="Main">
            {NAV[me.role].map((n) => (
              <NavLink key={n.href} href={n.href} className={`side-link${active === n.href ? ' on' : ''}`} aria-current={active === n.href ? 'page' : undefined} title={n.label}>
                {/* one named pill: on navigation it glides from the old item to the new one */}
                {active === n.href && <ViewTransition name="side-pill" share="pill-morph" default="none"><span className="side-pill" aria-hidden="true" /></ViewTransition>}
                <Icon name={n.icon} size={20} /><span className="side-label">{n.label}</span><span className="side-short" aria-hidden="true">{n.short ?? n.label}</span>
              </NavLink>
            ))}
            <Settings userId={me.id} name={me.name} role={personLabel(me.role, me.division)} username={me.username} avatar={me.avatar_url} />
          </nav>
        </aside>

        <main className="main">
          <header className="top">
            <div className="top-left">
              {punches && <PunchButton state={punchState} since={att?.punch_in} tz={tz} />}
              {watcher && (
                <a className="pill dark" href="/api/export" download>
                  <span className="circle xs light"><Icon name="download" size={14} /></span>Export 30 days
                </a>
              )}
              <LiveClock tz={tz} />
              {watcher && (
                <form className="pill outline search" action={searchPath} role="search">
                  <Icon name="search" size={16} />
                  <input name="q" placeholder="Search people" aria-label="Search people" />
                </form>
              )}
            </div>
            <div className="top-right">
              <span className="who"><b>{me.name}</b><span>{personLabel(me.role, me.division)}</span></span>
              <ThemeToggle />
              <Avatar name={me.name} size={44} src={me.avatar_url} />
            </div>
          </header>
          {punches && <Notifier initial={inbox.filter((m) => !m.read_at)} />}
          <ViewTransition key={active} enter="page-in" exit="page-out" default="none">
            <div className="content">{children}</div>
          </ViewTransition>
          <footer className="app-foot"><PoweredBy /></footer>
        </main>
      </div>
      <Arrival />
    </>
  );
}
