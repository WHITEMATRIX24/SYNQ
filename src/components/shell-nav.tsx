'use client';
// The parts of the app frame that follow the URL. The frame lives in the (app) layout and stays put between pages,
// so the active tab and the page swap read the path here instead of being passed down by each page.
import { usePathname } from 'next/navigation';
import { ViewTransition, type ReactNode } from 'react';
import type { Role } from '@/lib/types';
import { NavLink } from './nav-link';
import { Icon } from './views';

export type NavItem = { href: string; label: string; icon: string; short?: string; badge?: number };

/** The tab a path belongs to: an exact or the longest prefix match; a person's page sits under whoever lists people. */
export function activeTab(path: string, items: NavItem[], role?: Role) {
  const hit = items.filter((n) => path === n.href || path.startsWith(n.href + '/')).sort((a, b) => b.href.length - a.href.length)[0];
  if (hit) return hit.href;
  if (role && path.startsWith('/people/')) return role === 'lead' ? '/team' : role === 'superadmin' ? '/admin/people' : '/people';
  return items[0]?.href ?? '';
}

export function SideNav({ items, role, children }: { items: NavItem[]; role?: Role; children: ReactNode }) {
  const active = activeTab(usePathname(), items, role);
  return (
    <nav className="side-nav" aria-label="Main">
      {items.map((n) => (
        // prefetch: each tab's whole page loads in the background, so a tap opens it at once (kept 2 min: staleTimes.static)
        <NavLink key={n.href} href={n.href} prefetch className={`side-link${active === n.href ? ' on' : ''}`} aria-current={active === n.href ? 'page' : undefined} title={n.label}>
          {/* one named pill: on navigation it glides from the old item to the new one */}
          {active === n.href && <ViewTransition name="side-pill" share="pill-morph" default="none"><span className="side-pill" aria-hidden="true" /></ViewTransition>}
          <Icon name={n.icon} size={20} />
          {!!n.badge && <span className="nav-badge"><span aria-hidden="true">{n.badge > 9 ? '9+' : n.badge}</span><span className="sr-only">, {n.badge} waiting for you</span></span>}
          <span className="side-label">{n.label}</span><span className="side-short" aria-hidden="true">{n.short ?? n.label}</span>
        </NavLink>
      ))}
      {children}
    </nav>
  );
}

/** The content area: a new tab fades the old page out and the new one in; a date or filter change swaps in place. */
export function PageSwap({ items, role, children }: { items: NavItem[]; role?: Role; children: ReactNode }) {
  const active = activeTab(usePathname(), items, role);
  return (
    <ViewTransition key={active} enter="page-in" exit="page-out" default="none">
      <div className="content">{children}</div>
    </ViewTransition>
  );
}
