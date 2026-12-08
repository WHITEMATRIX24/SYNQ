'use client';
// Synq's own dropdown, calendar and time picker. The native <select>, date and time fields opened the operating system's
// menus; these open the site's glass, with its motion and its blue, in both themes and on the phone's dark sheet.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { addDays, fmtDateLong } from '@/lib/format';
import { Avatar, Icon } from './views';

/* ---------------- the pop-up they share ---------------- */

/** closed → open → closing (the exit animation plays) → closed */
function usePop() {
  const [state, setState] = useState<'closed' | 'open' | 'closing'>('closed');
  const timer = useRef(0);
  const show = useCallback(() => { clearTimeout(timer.current); setState('open'); }, []);
  const close = useCallback(() => {
    setState((s) => (s === 'open' ? 'closing' : s));
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState((s) => (s === 'closing' ? 'closed' : s)), 140);
  }, []);
  return { open: state === 'open', shown: state !== 'closed', closing: state === 'closing', show, close };
}

// The pop-up lives in <body>, so no card clips it and it floats over the tab bar and modals, but it wears the colours of
// the surface its field sits on: the phone's dark sheet, or the page around a black highlight card.
const TOKENS = ['--card', '--text', '--muted', '--line', '--soft', '--ink', '--on-ink', '--glass', '--glass-strong', '--glass-soft', '--glass-rim', '--glass-shadow', '--shadow', '--accent', '--on-accent'];
const EDGE = 12; // from the screen's edges
const GAP = 6; // from its field

type PopProps = Omit<HTMLAttributes<HTMLDivElement>, 'children'> & {
  anchor: RefObject<HTMLElement | null>; closing: boolean; onClose: () => void; width?: number; minWidth?: number; children: ReactNode;
};

function Pop({ anchor, closing, onClose, width, minWidth = 0, className = '', children, ...rest }: PopProps) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current, a = anchor.current;
    if (!el || !a) return;
    const css = getComputedStyle(a.closest('.card.ink')?.parentElement ?? a);
    for (const t of TOKENS) el.style.setProperty(t, css.getPropertyValue(t).trim());
    el.style.colorScheme = css.colorScheme;
    const phone = matchMedia('(max-width: 760px)');
    let natural = 0, frame = 0;
    const place = () => {
      frame = 0;
      const r = a.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = innerHeight;
      if (r.bottom < 0 || r.top > vh) return onClose(); // its field scrolled out of sight
      const w = Math.min(vw - 2 * EDGE, width ?? Math.max(r.width, minWidth));
      el.style.width = `${w}px`;
      el.style.left = `${Math.max(EDGE, Math.min(r.left, vw - EDGE - w))}px`;
      if (!natural) { el.style.maxHeight = 'none'; natural = el.offsetHeight; }
      const floor = phone.matches ? Math.min(vh, document.querySelector('.side')?.getBoundingClientRect().top ?? vh) : vh; // clear of the phone's tab bar
      const below = floor - EDGE - GAP - r.bottom, above = r.top - EDGE - GAP;
      const up = natural > below && above > below;
      const h = Math.min(natural, up ? above : below);
      el.style.maxHeight = `${h}px`;
      el.style.top = `${up ? r.top - GAP - h : r.bottom + GAP}px`;
      el.dataset.side = up ? 'top' : 'bottom';
    };
    // follow the field as the page scrolls; scrolling the list itself moves nothing
    const later = (e: Event) => { if (!frame && !(e.target instanceof Node && el.contains(e.target))) frame = requestAnimationFrame(place); };
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!el.contains(t) && !a.contains(t) && !Array.from((a as HTMLButtonElement).labels ?? []).some((l) => l.contains(t))) onClose();
    };
    place();
    addEventListener('scroll', later, true);
    addEventListener('resize', later);
    document.addEventListener('pointerdown', outside, true);
    return () => {
      cancelAnimationFrame(frame);
      removeEventListener('scroll', later, true);
      removeEventListener('resize', later);
      document.removeEventListener('pointerdown', outside, true);
    };
  }, [anchor, onClose, width, minWidth]);
  return createPortal(<div ref={ref} className={`dd ${className}${closing ? ' leaving' : ''}`} {...rest}>{children}</div>, document.body);
}

/** Tab and Shift+Tab go round the pop-up's own buttons and lists instead of leaving it. */
function trapTab(e: KeyboardEvent<HTMLElement>) {
  const all = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]')).filter((b) => b.tabIndex >= 0);
  const next = all[(all.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1) + all.length) % all.length];
  if (next) { e.preventDefault(); next.focus(); }
}

/* ---------------- dropdown ---------------- */

export type Choice = {
  value: string;
  label: string;
  hint?: string; // muted, after the label: "lead", "in Platform"
  group?: string; // a heading over a run of options
  avatar?: { name: string; src?: string | null };
  icon?: string; // in place of an avatar: a team, nobody
  disabled?: boolean;
  on?: boolean; // ticked, in a picker whose own value stays empty (pick people, add a member)
};
/** What the closed field shows for an option, as the native one did: "Rahul (leads Platform)". */
const fieldText = (o: Choice) => (o.hint ? `${o.label} (${o.hint})` : o.label);

/** A dropdown. Closed, it is the size the native one was, so tables and cards don't shift; open, a glass list with avatars,
 *  group headings and a tick, for mouse, touch or keyboard (arrows, Home and End, Page keys, typing a name, Escape). */
export function Select({ value, options, onChange, label, placeholder = '', disabled, className = '', minWidth = 220 }: {
  value: string; options: Choice[]; onChange: (value: string) => void; label: string; placeholder?: string; disabled?: boolean; className?: string; minWidth?: number;
}) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { open, shown, closing, show, close } = usePop();
  const [active, setActive] = useState(-1);
  const typed = useRef({ text: '', at: 0 });
  const reveal = useRef<'centre' | 'near' | null>(null); // how the next change brings the active option into view
  const current = options.find((o) => o.value === value);
  const ticked = (o: Choice) => o.on ?? o.value === value;
  const usable = (i: number) => i >= 0 && i < options.length && !options[i].disabled;
  /** n usable options on from `from`, or `from` when there are none */
  const step = (from: number, dir: 1 | -1, n = 1) => {
    let at = from;
    for (let i = from + dir, left = n; left > 0 && i >= 0 && i < options.length; i += dir) if (usable(i)) { at = i; left--; }
    return at;
  };
  const go = (i: number, how: 'centre' | 'near' = 'near') => { reveal.current = how; setActive(i); };
  const openAt = (i: number) => { go(i, 'centre'); show(); btn.current?.focus({ preventScroll: true }); };
  const openList = () => { const i = options.findIndex((o) => o.value === value && !o.disabled); openAt(i >= 0 ? i : step(-1, 1)); };
  const choose = (i: number) => { if (!usable(i)) return; close(); if (options[i].value !== value) onChange(options[i].value); };
  /** Typing jumps to the next option starting with what was typed; one letter again and again cycles through them. */
  const seek = (ch: string) => {
    const t = typed.current, now = Date.now();
    t.text = now - t.at > 600 ? ch : t.text + ch;
    t.at = now;
    const q = t.text.toLowerCase(), same = [...q].every((c) => c === q[0]), needle = same ? q[0] : q;
    const from = same ? active + 1 : Math.max(active, 0);
    for (let k = 0; k < options.length; k++) {
      const i = (from + k) % options.length;
      if (usable(i) && options[i].label.toLowerCase().startsWith(needle)) return i;
    }
    return -1;
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const k = e.key, char = k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
    const typing = typed.current.text !== '' && Date.now() - typed.current.at < 600; // a space inside a typed name
    if (!open) {
      if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') openList();
      else if (k === 'Home') openAt(step(-1, 1));
      else if (k === 'End') openAt(step(options.length, -1));
      else if (char) { const i = seek(k); if (i >= 0) openAt(i); else openList(); }
      else return;
    } else if (k === 'Escape') { e.stopPropagation(); close(); } // the list, not the modal around it
    else if (k === 'Tab') return close();
    else if (k === 'Enter' || (k === ' ' && !typing)) choose(active);
    else if (k === 'ArrowDown') go(step(active, 1));
    else if (k === 'ArrowUp') { if (e.altKey) choose(active); else go(step(active, -1)); }
    else if (k === 'Home') go(step(-1, 1));
    else if (k === 'End') go(step(options.length, -1));
    else if (k === 'PageDown') go(step(active, 1, 10));
    else if (k === 'PageUp') go(step(active, -1, 10));
    else if (char) { const i = seek(k); if (i >= 0) go(i); }
    else return;
    e.preventDefault();
  };
  useLayoutEffect(() => {
    const l = list.current, how = reveal.current;
    reveal.current = null;
    const el = l?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    if (!open || !how || !l || !el) return;
    if (how === 'centre') l.scrollTop = el.offsetTop - (l.clientHeight - el.offsetHeight) / 2;
    else if (el.offsetTop < l.scrollTop) l.scrollTop = el.offsetTop - 6;
    else if (el.offsetTop + el.offsetHeight > l.scrollTop + l.clientHeight) l.scrollTop = el.offsetTop + el.offsetHeight - l.clientHeight + 6;
  }, [active, open]);

  const listId = `${id}-list`, optId = (i: number) => `${id}-${i}`;
  const faces = options.some((o) => o.avatar || o.icon);
  const runs: { group?: string; items: number[] }[] = [];
  options.forEach((o, i) => { const r = runs.at(-1); if (r && r.group === o.group) r.items.push(i); else runs.push({ group: o.group, items: [i] }); });
  const row = (i: number) => {
    const o = options[i], on = ticked(o);
    return (
      <div key={o.value} id={optId(i)} data-i={i} role="option" aria-selected={on} aria-disabled={o.disabled || undefined}
        className={`dd-opt${i === active ? ' active' : ''}`} onPointerMove={() => { if (i !== active) setActive(i); }} onClick={() => choose(i)}>
        {o.avatar ? <Avatar name={o.avatar.name} src={o.avatar.src} size={26} />
          : o.icon ? <span className="dd-ico"><Icon name={o.icon} size={14} /></span> : faces && <span className="dd-ico blank" />}
        <span className="dd-label">{o.label}{o.hint && <small>{o.hint}</small>}</span>
        {on && <Icon name="check" size={16} />}
      </div>
    );
  };
  return (
    <>
      <button ref={btn} type="button" className={`select${className ? ` ${className}` : ''}`} disabled={disabled}
        role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={shown ? listId : undefined}
        aria-activedescendant={open && options[active] ? optId(active) : undefined}
        onClick={() => (open ? close() : openList())} onKeyDown={onKey} onKeyUp={(e) => { if (e.key === ' ') e.preventDefault(); }}>
        <span className="select-val">
          {[placeholder, ...options.map(fieldText)].map((t, i) => <span key={i} aria-hidden="true">{t}</span>)}
          <span className="select-now">{current ? fieldText(current) : placeholder}</span>
        </span>
        <svg className="select-chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {shown && (
        <Pop anchor={btn} closing={closing} onClose={close} minWidth={minWidth} onMouseDown={(e) => e.preventDefault() /* focus stays on the field */}>
          <div ref={list} id={listId} role="listbox" aria-label={label} className="dd-list dd-scroll">
            {runs.map((r, n) => (r.group
              ? <div key={`g${n}`} role="group" aria-labelledby={`${id}-g${n}`} className="dd-grp"><div id={`${id}-g${n}`} role="presentation" className="dd-group">{r.group}</div>{r.items.map(row)}</div>
              : r.items.map(row)))}
          </div>
        </Pop>
      )}
    </>
  );
}

/* ---------------- calendar ---------------- */

const DOW = [['Mo', 'Monday'], ['Tu', 'Tuesday'], ['We', 'Wednesday'], ['Th', 'Thursday'], ['Fr', 'Friday'], ['Sa', 'Saturday'], ['Su', 'Sunday']] as const;
const monthOf = (d: string) => d.slice(0, 7);
const addMonths = (m: string, n: number) => {
  const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
const lastOf = (m: string) => addDays(`${addMonths(m, 1)}-01`, -1);
/** The same day of the month in month `m`, or its last day: Jan 31 → Feb 28. */
const sameDay = (m: string, d: string) => `${m}-${d.slice(8) > lastOf(m).slice(8) ? lastOf(m).slice(8) : d.slice(8)}`;
const monthName = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const clamp = (d: string, min?: string, max?: string) => (min && d < min ? min : max && d > max ? max : d);
/** "Wed, Dec 9", with the year when it isn't this year's: "Fri, Jan 1, 2027". */
const fieldDate = (d: string, today: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: d.slice(0, 4) !== today.slice(0, 4) ? 'numeric' : undefined });

/** The From–To pair a date field is one end of. `end` marks the To field: hovering a day previews the range up to it. */
type Range = { from: string; to: string; end?: boolean };

/** A date field. The value is "YYYY-MM-DD", or "" when empty (only a `clearable` field can be emptied). */
export function DateField({ value, onChange, today, label, min, max, range, clearable, disabled, placeholder = 'Pick a day' }: {
  value: string; onChange: (value: string) => void; today: string; label: string; min?: string; max?: string; range?: Range; clearable?: boolean; disabled?: boolean; placeholder?: string;
}) {
  const btn = useRef<HTMLButtonElement>(null);
  const { open, shown, closing, show, close } = usePop();
  const done = useCallback(() => { close(); btn.current?.focus({ preventScroll: true }); }, [close]);
  return (
    <>
      <button ref={btn} type="button" className={`pick-btn${value ? '' : ' empty'}`} disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${label}: ${value ? fmtDateLong(value) : 'not set'}`} onClick={() => (open ? close() : show())}>
        <span>{value ? fieldDate(value, today) : placeholder}</span><Icon name="calendar" size={18} />
      </button>
      {shown && (
        <Pop anchor={btn} closing={closing} onClose={close} width={304} role="dialog" aria-label={label}>
          <Calendar value={value} today={today} min={min} max={max} range={range} clearable={clearable} onPick={(d) => { if (d !== value) onChange(d); done(); }} onClose={done} />
        </Pop>
      )}
    </>
  );
}

function Calendar({ value, today, min, max, range, clearable, onPick, onClose }: {
  value: string; today: string; min?: string; max?: string; range?: Range; clearable?: boolean; onPick: (d: string) => void; onClose: () => void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(() => clamp(value || today, min, max)); // the day the keyboard is on
  const [view, setView] = useState(() => monthOf(clamp(value || today, min, max)));
  const [dir, setDir] = useState(0); // which way the month last turned, for the slide
  const [hover, setHover] = useState<string | null>(null);
  const moved = useRef(true); // move focus onto `focus` after this render: on opening, and when the keyboard moves
  const allowed = (d: string) => (!min || d >= min) && (!max || d <= max);
  const show = (m: string) => { if (m !== view) { setDir(m > view ? 1 : -1); setView(m); } };
  const moveTo = (d: string) => { const t = clamp(d, min, max); moved.current = true; setFocus(t); show(monthOf(t)); };
  const turn = (n: 1 | -1) => { const m = addMonths(view, n); show(m); setFocus(clamp(sameDay(m, focus), min, max)); };
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    root.current?.querySelector<HTMLButtonElement>(`[data-d="${focus}"]`)?.focus({ preventScroll: true });
  }, [focus, view]);
  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const k = e.key, dow = (new Date(focus + 'T12:00:00Z').getUTCDay() + 6) % 7; // 0 is Monday
    const to = k === 'ArrowLeft' ? addDays(focus, -1) : k === 'ArrowRight' ? addDays(focus, 1)
      : k === 'ArrowUp' ? addDays(focus, -7) : k === 'ArrowDown' ? addDays(focus, 7)
      : k === 'Home' ? addDays(focus, -dow) : k === 'End' ? addDays(focus, 6 - dow)
      : k === 'PageUp' || k === 'PageDown' ? sameDay(addMonths(monthOf(focus), (k === 'PageUp' ? -1 : 1) * (e.shiftKey ? 12 : 1)), focus) : null;
    if (to) { e.preventDefault(); moveTo(to); }
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onClose(); } // the calendar, not the modal around it
    else if (e.key === 'Tab') trapTab(e);
  };

  // the range band: From to To, or From to the hovered day while the To field is open
  const lo = range?.from;
  const hi = range ? (range.end && hover && hover >= range.from && allowed(hover) ? hover : range.to) : undefined;
  const banded = !!lo && !!hi && lo < hi;
  const first = `${view}-01`;
  const start = addDays(first, -((new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, i) => addDays(start, w * 7 + i)));
  const cell = (d: string) => {
    const band = banded && d >= lo! && d <= hi!;
    const on = d === value || (!!range && (d === range.from || d === range.to));
    const cls = ['cal-d', monthOf(d) !== view && 'out', d === today && 'today', on && 'on', range?.end && d === hover && d === hi && d !== range.to && 'preview'].filter(Boolean).join(' ');
    return (
      <span key={d} role="gridcell" aria-selected={d === value} className={band ? `band${d === lo ? ' lo' : ''}${d === hi ? ' hi' : ''}` : undefined}>
        <button type="button" data-d={d} className={cls} tabIndex={d === focus ? 0 : -1} aria-disabled={!allowed(d) || undefined}
          aria-current={d === today ? 'date' : undefined} aria-label={fmtDateLong(d)}
          onClick={() => { if (allowed(d)) onPick(d); }} onPointerEnter={range?.end ? () => setHover(d) : undefined}>
          {Number(d.slice(8))}
        </button>
      </span>
    );
  };
  return (
    <div ref={root} className="dd-scroll cal-pop" onKeyDown={onKey}>
      <div className="cal-top">
        <button type="button" className="icon-btn" onClick={() => turn(-1)} disabled={!!min && lastOf(addMonths(view, -1)) < min} aria-label="Previous month"><Icon name="left" size={16} /></button>
        <b id={`${id}-m`} aria-live="polite">{monthName(view)}</b>
        <button type="button" className="icon-btn" onClick={() => turn(1)} disabled={!!max && `${addMonths(view, 1)}-01` > max} aria-label="Next month"><Icon name="right" size={16} /></button>
      </div>
      <div className="cal-grid" role="grid" aria-labelledby={`${id}-m`} onKeyDown={onGridKey} onPointerLeave={() => setHover(null)}>
        <div role="row" className="cal-dows">{DOW.map(([s, l]) => <span key={s} role="columnheader" aria-label={l}>{s}</span>)}</div>
        <div key={view} role="rowgroup" className={`cal-weeks${dir > 0 ? ' next' : dir < 0 ? ' prev' : ''}`}>
          {weeks.map((w) => <div key={w[0]} role="row" className="cal-week">{w.map(cell)}</div>)}
        </div>
      </div>
      <div className="pop-foot">
        <button type="button" disabled={!allowed(today)} onClick={() => onPick(today)}>Today</button>
        {clearable && value && <button type="button" className="quiet" onClick={() => onPick('')}>Clear</button>}
      </div>
    </div>
  );
}

/* ---------------- time ---------------- */

const pad2 = (n: number) => String(n).padStart(2, '0');
/** "09:30" → "9:30 AM", the way punch times read everywhere else. */
const clockText = (v: string) => { const h = Number(v.slice(0, 2)); return `${h % 12 || 12}:${v.slice(3, 5)} ${h < 12 ? 'AM' : 'PM'}`; };

/** A time field. The value is "HH:MM" on the 24-hour clock; it shows and is picked as hour, minute and AM or PM. */
export function TimeField({ value, onChange, label, disabled }: { value: string; onChange: (value: string) => void; label: string; disabled?: boolean }) {
  const btn = useRef<HTMLButtonElement>(null);
  const { open, shown, closing, show, close } = usePop();
  const done = useCallback(() => { close(); btn.current?.focus({ preventScroll: true }); }, [close]);
  return (
    <>
      <button ref={btn} type="button" className="pick-btn" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${label}: ${clockText(value)}`} onClick={() => (open ? close() : show())}>
        <span>{clockText(value)}</span><Icon name="clock" size={18} />
      </button>
      {shown && (
        <Pop anchor={btn} closing={closing} onClose={close} width={252} role="dialog" aria-label={label}>
          <Clock value={value} onChange={onChange} onDone={done} />
        </Pop>
      )}
    </>
  );
}

function Clock({ value, onChange, onDone }: { value: string; onChange: (value: string) => void; onDone: () => void }) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const opened = useRef(true);
  const h = Number(value.slice(0, 2)), m = Number(value.slice(3, 5)), pm = h >= 12;
  const set = (hh: number, mm: number) => onChange(`${pad2(hh)}:${pad2(mm)}`);
  const cols = [
    { name: 'Hour', items: Array.from({ length: 12 }, (_, i) => i + 1).map((n) => ({ text: String(n), on: (h % 12 || 12) === n, pick: () => set((n % 12) + (pm ? 12 : 0), m) })) },
    { name: 'Minute', items: Array.from({ length: 60 }, (_, n) => ({ text: pad2(n), on: m === n, pick: () => set(h, n) })) },
    { name: 'AM or PM', items: ['AM', 'PM'].map((t, i) => ({ text: t, on: pm === (i === 1), pick: () => set((h % 12) + (i ? 12 : 0), m) })) },
  ];
  useLayoutEffect(() => { // keep each column's choice in sight: centred on opening, then just into view
    const centre = opened.current;
    opened.current = false;
    root.current?.querySelectorAll<HTMLElement>('.time-col').forEach((col) => {
      const el = col.querySelector<HTMLElement>('[aria-selected="true"]');
      if (!el) return;
      if (centre) col.scrollTop = el.offsetTop - (col.clientHeight - el.offsetHeight) / 2;
      else if (el.offsetTop < col.scrollTop) col.scrollTop = el.offsetTop - 4;
      else if (el.offsetTop + el.offsetHeight > col.scrollTop + col.clientHeight) col.scrollTop = el.offsetTop + el.offsetHeight - col.clientHeight + 4;
    });
  }, [value]);
  useEffect(() => { root.current?.querySelector<HTMLElement>('.time-col')?.focus({ preventScroll: true }); }, []);
  const onColKey = (items: (typeof cols)[number]['items'], e: KeyboardEvent<HTMLDivElement>) => {
    const n = items.length, i = items.findIndex((x) => x.on), k = e.key;
    const j = k === 'ArrowDown' ? (i + 1) % n : k === 'ArrowUp' ? (i - 1 + n) % n : k === 'Home' ? 0 : k === 'End' ? n - 1
      : k === 'PageDown' ? Math.min(n - 1, i + 10) : k === 'PageUp' ? Math.max(0, i - 10) : -1;
    if (j >= 0) { e.preventDefault(); items[j].pick(); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); onDone(); }
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onDone(); }
    else if (e.key === 'Tab') trapTab(e);
  };
  return (
    <div ref={root} className="dd-scroll time-pop" onKeyDown={onKey}>
      <div className="time-cols">
        {cols.map((c, ci) => (
          <div key={c.name} className="time-col" role="listbox" tabIndex={0} aria-label={c.name}
            aria-activedescendant={`${id}-${ci}-${c.items.findIndex((x) => x.on)}`} onKeyDown={(e) => onColKey(c.items, e)}>
            {c.items.map((x, i) => (
              <div key={x.text} id={`${id}-${ci}-${i}`} role="option" aria-selected={x.on} onClick={x.pick}>{x.text}</div>
            ))}
          </div>
        ))}
      </div>
      <div className="pop-foot"><span className="muted sm">{clockText(value)}</span><button type="button" onClick={onDone}>Done</button></div>
    </div>
  );
}
