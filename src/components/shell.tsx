// The app frame from the reference: frosted outer frame, white icon sidebar, black circular top-bar tools.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getClock, homeFor } from '@/lib/session';
import { currentAttendance, openMessages, pendingFor, waitingRequests } from '@/lib/data';
import { isBd, isWorkerRole, personLabel } from '@/lib/format';
import type { Profile, Role } from '@/lib/types';
import { Arrival, RefreshOnReturn, RememberHome, LiveClock, Notifier, PunchButton, Settings, ThemeToggle } from './client';
import { Avatar, Backdrop, Icon } from './views';
import { PageSwap, SideNav, type NavItem } from './shell-nav';
import { PoweredBy, SynqMark } from './brand';

// `short` is the label under the icon in the phone tab bar; `label` is the desktop tooltip.
export const NAV: Record<Role, NavItem[]> = {
  // most-used first: the day's view, approvals, who's away and the report; then people and teams; then the monthly pages
  superadmin: [
    { href: '/admin', label: 'Overview', icon: 'grid' },
    { href: '/leave', label: 'Leave & time off', icon: 'sun', short: 'Leave' },
    { href: '/calendar', label: 'Calendar', icon: 'calendar' },
    { href: '/report', label: 'Daily report', icon: 'report', short: 'Report' },
    { href: '/admin/people', label: 'People', icon: 'users' },
    { href: '/admin/teams', label: 'Teams', icon: 'team' },
    { href: '/sprints', label: 'Incentive sprints', icon: 'target', short: 'Sprints' },
    { href: '/clients', label: 'Clients', icon: 'briefcase' },
    { href: '/admin/activity', label: 'Activity log', icon: 'activity', short: 'Activity' },
  ],
  admin: [
    { href: '/dashboard', label: 'Overview', icon: 'grid' },
    { href: '/leave', label: 'Leave & time off', icon: 'sun', short: 'Leave' },
    { href: '/calendar', label: 'Calendar', icon: 'calendar' },
    { href: '/report', label: 'Daily report', icon: 'report', short: 'Report' },
    { href: '/people', label: 'People & ratings', icon: 'users', short: 'People' },
    { href: '/sprints', label: 'Incentive sprints', icon: 'target', short: 'Sprints' },
    { href: '/clients', label: 'Clients', icon: 'briefcase' },
  ],
  lead: [
    { href: '/team', label: 'My team', icon: 'team', short: 'Team' },
    { href: '/leave', label: 'Leave & time off', icon: 'sun', short: 'Leave' },
    { href: '/calendar', label: 'Calendar', icon: 'calendar' },
    { href: '/sprint', label: 'Incentive sprint', icon: 'target', short: 'Sprint' },
    { href: '/history', label: 'My history', icon: 'history', short: 'History' },
  ],
  employee: [
    { href: '/today', label: 'Today', icon: 'clock' },
    { href: '/leave', label: 'Leave & time off', icon: 'sun', short: 'Leave' },
    { href: '/calendar', label: 'Calendar', icon: 'calendar' },
    { href: '/history', label: 'My history', icon: 'history', short: 'History' },
  ],
  intern: [
    { href: '/today', label: 'Today', icon: 'clock' },
    { href: '/leave', label: 'Leave & time off', icon: 'sun', short: 'Leave' },
    { href: '/calendar', label: 'Calendar', icon: 'calendar' },
    { href: '/history', label: 'My history', icon: 'history', short: 'History' },
  ],
};

const PIPELINE: NavItem = { href: '/pipeline', label: 'BD pipeline', icon: 'rupee', short: 'Pipeline' };
/** The tabs for this person: Business Development gets the pipeline second, management right after the daily report. */
export function navFor(me: Pick<Profile, 'role' | 'division'>): NavItem[] {
  const nav = [...NAV[me.role]];
  if (isBd(me)) nav.splice(1, 0, PIPELINE);
  else if (me.role === 'admin' || me.role === 'superadmin') nav.splice(nav.findIndex((n) => n.href === '/report') + 1, 0, PIPELINE);
  return nav;
}

/** The app frame, rendered once by the (app) layout: it stays on screen while pages change inside it. */
export async function Shell({ me, children }: { me: Profile; children: ReactNode }) {
  const punches = isWorkerRole(me.role);
  const watcher = me.role === 'admin' || me.role === 'superadmin';
  const clock = getClock();
  const [{ today, tz }, att, inbox, pending, asks] = await Promise.all([
    clock,
    punches ? clock.then((c) => currentAttendance(me.id, c.today)) : null,
    punches ? openMessages(me.id) : [],
    pendingFor(me).catch(() => 0), // leave and punch fixes waiting on this person: a count on the Leave tab, never worth breaking the frame
    watcher ? waitingRequests().catch(() => 0) : 0, // client requests waiting: a count on the Clients tab
  ]);
  const badges: Record<string, number> = { '/leave': pending, '/clients': asks };
  const nav = navFor(me).map((n) => (badges[n.href] ? { ...n, badge: badges[n.href] } : n));
  // a team lead can punch in a second time the same day, to finish work later
  const again = me.role === 'lead' && !!att?.punch_out && !att.in_2 && att.date === today;
  const punchState = !att || again ? 'out' : att.punch_out ? 'done' : 'in';
  const searchPath = me.role === 'superadmin' ? '/admin/people' : '/people';

  return (
    <>
      <Backdrop />
      <div className="frame">
        <aside className="side">
          <Link href={NAV[me.role][0].href} className="side-brand" aria-label="Synq home">
            <span className="logo"><SynqMark size={32} /></span><span className="side-word" aria-hidden="true">synq</span>
          </Link>
          <SideNav items={nav} role={me.role}>
            <Settings userId={me.id} name={me.name} role={personLabel(me.role, me.division)} username={me.username} avatar={me.avatar_url} />
          </SideNav>
        </aside>

        <main className="main">
          <header className="top">
            <div className="top-left">
              {punches && <PunchButton state={punchState} since={att?.in_2 ?? att?.punch_in} tz={tz} again={again} />}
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
          <PageSwap items={NAV[me.role]} role={me.role}>{children}</PageSwap>
          <footer className="app-foot"><PoweredBy /></footer>
        </main>
      </div>
      <Arrival />
      <RefreshOnReturn />
      <RememberHome to={homeFor(me.role)} />
    </>
  );
}
