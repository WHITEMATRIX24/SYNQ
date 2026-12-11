'use client';
// Tap a day on the calendar: a card grows out of that square, floats beside it with the day's details, and shrinks back
// into it on close. The grid stays server-rendered; this only listens for clicks on its [data-day] buttons.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Avatar, Icon } from './views';

export type DayInfo = {
  title: string;
  note: string | null; // "Today" or "Weekend"
  day: { name: string; wfh: boolean } | null; // a company holiday or a company-wide WFH day
  people: { key: string; name: string; avatar: string | null; kind: string; what: string; span: string | null }[];
};

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The transform that lays the card exactly over the cell (the card's origin is its top-left corner). */
const over = (cell: HTMLElement, el: HTMLElement) => {
  const c = cell.getBoundingClientRect(), p = el.getBoundingClientRect();
  return `translate(${c.left - p.left}px, ${c.top - p.top}px) scale(${c.width / p.width}, ${c.height / p.height})`;
};
/** Beside the cell (right, else left), else below or above it; always inside the screen and clear of the phone's tab bar. */
function place(el: HTMLElement, cell: HTMLElement) {
  const M = 12, GAP = 10, vw = innerWidth, vh = innerHeight, bottom = vw < 760 ? 96 : M;
  const w = Math.min(320, vw - 2 * M);
  el.style.width = `${w}px`;
  const h = el.offsetHeight, c = cell.getBoundingClientRect();
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  let left: number, top: number;
  if (c.right + GAP + w <= vw - M) { left = c.right + GAP; top = clamp(c.top, M, vh - bottom - h); }
  else if (c.left - GAP - w >= M) { left = c.left - GAP - w; top = clamp(c.top, M, vh - bottom - h); }
  else {
    left = clamp(c.left + c.width / 2 - w / 2, M, vw - M - w);
    top = c.bottom + GAP + h <= vh - bottom ? c.bottom + GAP : Math.max(M, c.top - GAP - h);
  }
  el.style.left = `${left + scrollX}px`; // in the page, not the screen: it scrolls along with its day
  el.style.top = `${top + scrollY}px`;
}

export function DayDetails({ days, children }: { days: Record<string, DayInfo>; children: ReactNode }) {
  const [open, setOpen] = useState<{ date: string; cell: HTMLElement } | null>(null);
  const pop = useRef<HTMLDivElement>(null);
  const closing = useRef(false);

  const close = useCallback((focusBack = true) => {
    const el = pop.current;
    if (!open || !el || closing.current) return;
    closing.current = true;
    const done = () => {
      closing.current = false;
      setOpen(null);
      if (focusBack) open.cell.focus({ preventScroll: true });
    };
    if (reduced()) { el.animate({ opacity: [1, 0] }, { duration: 120, fill: 'forwards' }).finished.then(done); return; }
    el.querySelector('.day-pop-in')?.animate({ opacity: [1, 0] }, { duration: 100, fill: 'forwards' });
    el.animate([{ transform: 'none', opacity: 1 }, { transform: over(open.cell, el), opacity: 0 }],
      { duration: 280, easing: 'cubic-bezier(0.4, 0, 0.7, 1)', fill: 'forwards' }).finished.then(done);
  }, [open]);

  // grow out of the day: first laid over the cell, then released to its place with a soft settle
  useLayoutEffect(() => {
    const el = pop.current;
    if (!open || !el) return;
    place(el, open.cell);
    el.focus({ preventScroll: true });
    if (reduced()) { el.animate({ opacity: [0, 1] }, { duration: 140 }); return; }
    el.animate([{ transform: over(open.cell, el), opacity: 0.35 }, { transform: 'none', opacity: 1 }],
      { duration: 480, easing: 'cubic-bezier(0.2, 1.08, 0.32, 1)' });
    el.querySelector('.day-pop-in')?.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }],
      { duration: 280, delay: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
  }, [open]);

  // the open day stays lit while its card is up
  useEffect(() => {
    if (!open) return;
    const cell = open.cell;
    cell.setAttribute('data-open', '');
    return () => cell.removeAttribute('data-open');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!pop.current?.contains(t) && !t.closest?.('[data-day]')) close(false); // a day's own click switches days
    };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    const resize = () => close(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    addEventListener('resize', resize);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); removeEventListener('resize', resize); };
  }, [open, close]);

  const onClick = (e: MouseEvent) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-day]');
    const date = cell?.dataset.day;
    if (!cell || !date || !days[date] || closing.current) return;
    if (open?.date === date) return close();
    setOpen({ date, cell });
  };

  const info = open ? days[open.date] : null;
  return (
    <div className="cal-wrap" onClick={onClick}>
      {children}
      {open && info && createPortal(
        <div ref={pop} key={open.date} className="day-pop" role="dialog" aria-label={info.title} tabIndex={-1}>
          <div className="day-pop-in">
            <div className="day-pop-head">
              <span><b>{info.title}</b>{(info.note || info.people.length > 0) && <small>{[info.note, info.people.length && `${info.people.length} away`].filter(Boolean).join(' · ')}</small>}</span>
              <button type="button" className="icon-btn" onClick={() => close()} aria-label="Close"><Icon name="x" size={16} /></button>
            </div>
            {info.day && (
              <p className={`day-pop-tag kind-${info.day.wfh ? 'wfh' : 'hol'}`}>
                <Icon name={info.day.wfh ? 'home' : 'calendar'} size={15} />
                <span><b>{info.day.name}</b><small>{info.day.wfh ? 'Everyone works from home' : 'Company holiday'}</small></span>
              </p>
            )}
            {info.people.length > 0 ? (
              <ul className="day-pop-list">
                {info.people.map((p) => (
                  <li key={p.key} className={`kind-${p.kind}`}>
                    <Avatar name={p.name} size={32} src={p.avatar} />
                    <span><b>{p.name}</b><small>{p.what}{p.span ? ` · ${p.span}` : ''}</small></span>
                    <i aria-hidden="true" />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="day-pop-empty">
                {info.day && !info.day.wfh ? 'The office is closed.' : info.note === 'Weekend' ? 'Weekend. Nobody is on leave.' : 'Everyone is in. Nobody is on leave or working from home.'}
              </p>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
