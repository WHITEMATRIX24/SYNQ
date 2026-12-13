'use client';
// The parts of the app frame that follow the URL. The frame lives in the (app) layout and stays put between pages,
// so the active tab and the page swap read the path here instead of being passed down by each page.
import { usePathname, useRouter } from 'next/navigation';
import { ViewTransition, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Role } from '@/lib/types';
import { NavLink } from './nav-link';
import { Icon } from './views';

export type NavItem = { href: string; label: string; icon: string; short?: string; badge?: number; foot?: boolean }; // foot: sits at the rail's bottom, above Settings
/** A topic in the rail: its pages open beneath it. On a phone the topics flatten into the tab bar and its Menu. */
export type NavGroup = { label: string; icon: string; short?: string; items: NavItem[] };
export type NavEntry = NavItem | NavGroup;
export const isGroup = (e: NavEntry): e is NavGroup => 'items' in e;
export const flatNav = (entries: NavEntry[]) => entries.flatMap((e) => (isGroup(e) ? e.items : [e]));

/** The tab a path belongs to: an exact or the longest prefix match; a person's page sits under whoever lists people. */
export function activeTab(path: string, items: NavItem[], role?: Role) {
  const hit = items.filter((n) => path === n.href || path.startsWith(n.href + '/')).sort((a, b) => b.href.length - a.href.length)[0];
  if (hit) return hit.href;
  if (role && path.startsWith('/people/')) return role === 'lead' ? '/team' : role === 'superadmin' ? '/admin/people' : '/people';
  return items[0]?.href ?? '';
}

const count = (n: number) => (n > 9 ? '9+' : n);
function Badge({ n }: { n?: number }) {
  return n ? <span className="nav-badge"><span aria-hidden="true">{count(n)}</span><span className="sr-only">, {n} waiting for you</span></span> : null;
}
const sum = (items: NavItem[]) => items.reduce((n, x) => n + (x.badge ?? 0), 0);
const plainClick = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

function Tab({ n, active, i, pill, onGo }: { n: NavItem; active: string; i: number; pill: boolean; onGo?: () => void }) {
  const on = active === n.href;
  return (
    // prefetch: each tab's whole page loads in the background, so a tap opens it at once (kept 2 min: staleTimes.static)
    <NavLink href={n.href} prefetch className={`side-link${on ? ' on' : ''}${n.foot ? ' side-foot' : ''}`} aria-current={on ? 'page' : undefined} title={n.label}
      style={{ '--n': i } as CSSProperties} onClick={onGo}>
      {/* one named pill: on navigation it glides from the old item to the new one */}
      {on && pill && <ViewTransition name="side-pill" share="pill-morph" default="none"><span className="side-pill" aria-hidden="true" /></ViewTransition>}
      <Icon name={n.icon} size={20} />
      <Badge n={n.badge} />
      <span className="side-label">{n.label}</span><span className="side-short" aria-hidden="true">{n.short ?? n.label}</span>
    </NavLink>
  );
}

const PHONE = '(max-width: 760px)';
const watchPhone = (cb: () => void) => { const q = matchMedia(PHONE); q.addEventListener('change', cb); return () => q.removeEventListener('change', cb); };
const usePhone = () => useSyncExternalStore(watchPhone, () => matchMedia(PHONE).matches, () => false);

/** The rail on wide screens and the bottom tab bar on phones; both are in the page and CSS shows one.
 *  `tabs`: the pages that get a tab of their own on a phone; the rest, and `children` (Settings), sit in its Menu. */
export function SideNav({ items, tabs, role, children }: { items: NavEntry[]; tabs?: string[]; role?: Role; children: ReactNode }) {
  const path = usePathname();
  const flat = flatNav(items);
  const active = activeTab(path, flat, role);
  const phone = usePhone();
  return (
    <>
      <RailNav items={items} active={active} pill={!phone}>{phone ? null : children}</RailNav>
      <PhoneNav items={items} tabs={tabs ?? flat.slice(0, 4).map((n) => n.href)} active={active} path={path} live={phone}>{phone ? children : null}</PhoneNav>
    </>
  );
}

/** The rail: topics open one at a time beneath themselves; the topic holding the current page starts open. */
function RailNav({ items, active, pill, children }: { items: NavEntry[]; active: string; pill: boolean; children: ReactNode }) {
  const home = items.find((e) => isGroup(e) && e.items.some((n) => n.href === active))?.label ?? null;
  const [open, setOpen] = useState<string | null | undefined>(undefined); // undefined: follow the current page's topic
  const shown = open === undefined ? home : open;
  return (
    <nav className="side-nav rail-nav" aria-label="Main">
      {items.map((e, i) => {
        if (!isGroup(e)) return <Tab key={e.href} n={e} active={active} i={i} pill={pill} />;
        const id = `nav-${e.label.toLowerCase().replace(/\W+/g, '-')}`;
        const isOpen = shown === e.label;
        return (
          <div key={e.label} className={`side-group${e.label === home ? ' has-active' : ''}`} data-open={isOpen || undefined} style={{ '--n': i } as CSSProperties}>
            <button type="button" className="side-link side-group-btn" aria-expanded={isOpen} aria-controls={id} title={e.label} onClick={() => setOpen(isOpen ? null : e.label)}>
              <Icon name={e.icon} size={20} />
              <Badge n={isOpen ? 0 : sum(e.items)} />
              <span className="side-label">{e.label}</span><span className="side-short" aria-hidden="true">{e.short ?? e.label}</span>
              <span className="side-caret" aria-hidden="true"><Icon name="right" size={14} /></span>
            </button>
            <div className="side-tray" id={id} role="group" aria-label={e.label}>
              <div className="side-tray-in">
                {e.items.map((n) => <Tab key={n.href} n={n} active={active} i={i} pill={pill} onGo={() => setOpen(undefined)} />)}
              </div>
            </div>
          </div>
        );
      })}
      {children}
    </nav>
  );
}

/** The phone tab bar: the main tabs and a Menu. One pill slides under the chosen tab the moment it's tapped; a finger
 *  dragged along the bar carries the pill and opens the tab it's lifted on. The Menu opens a sheet with everything else. */
function PhoneNav({ items, tabs, active, path, live, children }: { items: NavEntry[]; tabs: string[]; active: string; path: string; live: boolean; children: ReactNode }) {
  const router = useRouter();
  const flat = flatNav(items);
  const main = tabs.map((h) => flat.find((n) => n.href === h)).filter((n): n is NavItem => !!n);
  const sections: { title: string; items: NavItem[] }[] = [];
  const loose: NavItem[] = [];
  for (const e of items) {
    if (isGroup(e)) { const rest = e.items.filter((n) => !tabs.includes(n.href)); if (rest.length) sections.push({ title: e.label, items: rest }); }
    else if (!tabs.includes(e.href)) loose.push(e);
  }
  if (loose.length) sections.push({ title: 'More', items: loose });
  const extra = sections.flatMap((x) => x.items);
  const n = main.length + 1, MENU = main.length;

  const [menuAt, setMenuAt] = useState<string | null>(null); // open on this path only: any navigation closes it
  const open = menuAt === path;
  const [tap, setTap] = useState<{ from: string; i: number } | null>(null); // the tab just tapped, before its page arrives
  const [scrub, setScrub] = useState<number | null>(null);
  const bar = useRef<HTMLElement>(null);
  const drag = useRef<{ x: number; on: boolean; i: number } | null>(null);
  const swallow = useRef(false);

  const at = main.findIndex((t) => t.href === active);
  const here = at >= 0 ? at : extra.some((x) => x.href === active) ? MENU : -1;
  const idx = scrub ?? (open ? MENU : tap && tap.from === path ? tap.i : here);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuAt(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open]);

  const go = (i: number) => {
    if (i === MENU) { setMenuAt(open ? null : path); return; }
    setMenuAt(null);
    if (main[i].href !== active) { setTap({ from: path, i }); router.push(main[i].href); }
  };
  const indexAt = (x: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(n - 1, Math.floor(((x - r.left) / r.width) * n)));
  };

  const sheet = (
    <>
      <div className={`pmenu-scrim${open ? ' open' : ''}`} onClick={() => setMenuAt(null)} aria-hidden="true" />
      <div className={`pmenu${open ? ' open' : ''}`} id="phone-menu" role="dialog" aria-label="Menu" aria-hidden={!open} inert={!open}>
        {sections.map((sec) => (
          <section key={sec.title} className="pmenu-sec">
            <h3 className="pmenu-title">{sec.title}</h3>
            {sec.items.map((it) => (
              <NavLink key={it.href} href={it.href} prefetch className={`pmenu-row${it.href === active ? ' on' : ''}`} aria-current={it.href === active ? 'page' : undefined}
                onClick={() => setMenuAt(null)}>
                <span className="pmenu-ico"><Icon name={it.icon} size={19} /></span>
                <span className="pmenu-label">{it.label}</span>
                <Badge n={it.badge} />
                <Icon name="right" size={16} />
              </NavLink>
            ))}
          </section>
        ))}
        {children && (
          <section className="pmenu-sec">
            <h3 className="pmenu-title">Account</h3>
            <div className="pmenu-account" onClickCapture={() => setMenuAt(null)}>{children}</div>
          </section>
        )}
      </div>
    </>
  );

  return (
    <>
      <nav ref={bar} className={`side-nav pnav${scrub !== null ? ' scrubbing' : ''}`} aria-label="Main" data-i={idx} style={{ '--n': n, '--i': idx } as CSSProperties}
        onPointerDown={(e) => { if (e.button === 0) drag.current = { x: e.clientX, on: false, i: idx }; }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          if (!d.on) {
            if (Math.abs(e.clientX - d.x) < 8) return;
            d.on = true;
            bar.current?.setPointerCapture(e.pointerId);
          }
          const i = indexAt(e.clientX);
          if (i !== d.i) { d.i = i; setScrub(i); navigator.vibrate?.(4); } else if (scrub === null) setScrub(i);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (!d?.on) return;
          swallow.current = true; // the click that follows the lift belongs to the drag
          setTimeout(() => { swallow.current = false; }, 80);
          setScrub(null);
          go(d.i);
        }}
        onPointerCancel={() => { drag.current = null; setScrub(null); }}
        onClickCapture={(e) => { if (swallow.current) { e.preventDefault(); e.stopPropagation(); } }}>
        <span className="pnav-pill" aria-hidden="true" />
        {main.map((t, i) => (
          <NavLink key={t.href} href={t.href} prefetch className={`side-link${idx === i ? ' on' : ''}`} aria-current={active === t.href ? 'page' : undefined}
            onClick={(e) => { if (plainClick(e.nativeEvent)) { setMenuAt(null); if (t.href !== active) setTap({ from: path, i }); } }}>
            <Icon name={t.icon} size={20} />
            <Badge n={t.badge} />
            <span className="side-short">{t.short ?? t.label}</span>
          </NavLink>
        ))}
        <button type="button" className={`side-link pnav-more${idx === MENU ? ' on' : ''}`} aria-expanded={open} aria-controls="phone-menu" aria-haspopup="dialog"
          onClick={() => go(MENU)}>
          <Icon name={open ? 'x' : 'menu'} size={20} />
          <Badge n={open ? 0 : sum(extra)} />
          <span className="side-short">Menu</span>
        </button>
      </nav>
      {live && createPortal(sheet, document.body)}
    </>
  );
}

/** The content area: a new tab fades the old page out and the new one in; a date or filter change swaps in place. */
export function PageSwap({ items, role, children }: { items: NavEntry[]; role?: Role; children: ReactNode }) {
  const active = activeTab(usePathname(), flatNav(items), role);
  return (
    <ViewTransition key={active} enter="page-in" exit="page-out" default="none">
      <div className="content">{children}</div>
    </ViewTransition>
  );
}
