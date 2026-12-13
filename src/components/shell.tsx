// The app frame from the reference: frosted outer frame, white icon sidebar, black circular top-bar tools.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { getClock, homeFor } from '@/lib/session';
import { currentAttendance, openMessages, pendingFor, waitingRequests } from '@/lib/data';
import { isBd, isWorkerRole, personLabel } from '@/lib/format';
import type { Profile, Role } from '@/lib/types';
import { Arrival, RefreshOnReturn, RememberHome, LiveClock, Notifier, PunchButton, Settings, ThemeToggle } from './client';
import { Avatar, Backdrop, Icon } from './views';
import { PageSwap, SideNav, type NavEntry, type NavItem } from './shell-nav';
import { PoweredBy, SynqMark } from './brand';

// `short` is the label under the icon in the phone tab bar; `label` is the desktop tooltip. Pages are grouped by topic so
// the rail stays short: the day's view first, then time off, people, and the business (pipeline, clients, sprints).
const CALENDAR: NavItem = { href: '/calendar', label: 'Calendar', icon: 'calendar' };
const PIPELINE: NavItem = { href: '/pipeline', label: 'BD pipeline', icon: 'rupee', short: 'Pipeline' };
const SPRINTS: NavItem = { href: '/sprints', label: 'Incentive sprints', icon: 'target', short: 'Sprints' };
const CLIENTS: NavItem = { href: '/clients', label: 'Clients', icon: 'briefcase' };
const REPORT: NavItem = { href: '/report', label: 'Daily report', icon: 'report', short: 'Report' };
const HISTORY: NavItem = { href: '/history', label: 'My history', icon: 'history', short: 'History', foot: true };
const TIME_OFF: NavItem = { href: '/leave', label: 'Time off', icon: 'sun', short: 'Leave' };
/** Leave: your requests and approvals, and straight to the form. Management doesn't ask for leave, so theirs is one page. */
const leaveTopic = (asks: boolean): NavEntry => (asks
  ? { label: 'Leave', icon: 'sun', items: [TIME_OFF, { href: '/leave#apply', label: 'Apply for leave', icon: 'plus', short: 'Apply' }] }
  : { ...TIME_OFF, label: 'Leave & approvals' });

/** The rail for this person, top to bottom; History sits at the foot with Settings. Business Development also get the pipeline;
 *  tech leads also get the Day planner. A topic with one page is just that page. */
export function navFor(me: Pick<Profile, 'role' | 'division'>): NavEntry[] {
  const bd = isBd(me);
  const nav: Record<Role, NavEntry[]> = {
    superadmin: [
      { href: '/admin', label: 'Overview', icon: 'grid' },
      CALENDAR,
      leaveTopic(false),
      { label: 'People', icon: 'users', items: [{ href: '/admin/people', label: 'All people', icon: 'users', short: 'People' }, { href: '/admin/teams', label: 'Teams', icon: 'team' }, REPORT, { href: '/admin/activity', label: 'Activity log', icon: 'activity', short: 'Activity' }] },
      { label: 'Business', icon: 'briefcase', items: [PIPELINE, CLIENTS, SPRINTS] },
    ],
    admin: [
      { href: '/dashboard', label: 'Overview', icon: 'grid' },
      CALENDAR,
      leaveTopic(false),
      { label: 'People', icon: 'users', items: [{ href: '/people', label: 'People & ratings', icon: 'users', short: 'People' }, REPORT] },
      { label: 'Business', icon: 'briefcase', items: [PIPELINE, CLIENTS, SPRINTS] },
    ],
    lead: [
      { href: '/team', label: 'My team', icon: 'team', short: 'Team' },
      ...(bd ? [] : [{ href: '/plan', label: 'Week planner', icon: 'clock', short: 'Planner' }]),
      { href: '/sprint', label: 'Incentive sprint', icon: 'target', short: 'Sprint' },
      ...(bd ? [PIPELINE] : []),
      CALENDAR,
      leaveTopic(true),
      HISTORY,
    ],
    employee: [{ href: '/today', label: 'Today', icon: 'clock' }, ...(bd ? [PIPELINE] : []), CALENDAR, leaveTopic(true), HISTORY],
    intern: [{ href: '/today', label: 'Today', icon: 'clock' }, ...(bd ? [PIPELINE] : []), CALENDAR, leaveTopic(true), HISTORY],
  };
  return nav[me.role];
}

/** The phone bar's own tabs (the rest sit in its Menu): the pages someone opens every day, at most four. */
export function phoneTabs(me: Pick<Profile, 'role' | 'division'>): string[] {
  const bd = isBd(me);
  switch (me.role) {
    case 'superadmin': return ['/admin', '/admin/people', '/leave', '/pipeline'];
    case 'admin': return ['/dashboard', '/people', '/leave', '/pipeline'];
    case 'lead': return bd ? ['/team', '/sprint', '/pipeline', '/calendar'] : ['/team', '/plan', '/sprint', '/calendar'];
    default: return ['/today', '/calendar', ...(bd ? ['/pipeline'] : [])];
  }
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
  const badge = (n: NavItem) => (badges[n.href] ? { ...n, badge: badges[n.href] } : n);
  const nav = navFor(me).map((e) => ('items' in e ? { ...e, items: e.items.map(badge) } : badge(e)));
  // a team lead can punch in a second time the same day, to finish work later
  const again = me.role === 'lead' && !!att?.punch_out && !att.in_2 && att.date === today;
  const punchState = !att || again ? 'out' : att.punch_out ? 'done' : 'in';
  const searchPath = me.role === 'superadmin' ? '/admin/people' : '/people';

  return (
    <>
      <Backdrop />
      <div className="frame">
        <aside className="side">
          <Link href={homeFor(me.role)} className="side-brand" aria-label="Synq home">
            <span className="logo"><SynqMark size={32} /></span><span className="side-word" aria-hidden="true">synq</span>
          </Link>
          <SideNav items={nav} tabs={phoneTabs(me)} role={me.role}>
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
          <PageSwap items={nav} role={me.role}>{children}</PageSwap>
          <footer className="app-foot"><PoweredBy /></footer>
        </main>
      </div>
      <Arrival />
      <RefreshOnReturn />
      <RememberHome to={homeFor(me.role)} />
    </>
  );
}
