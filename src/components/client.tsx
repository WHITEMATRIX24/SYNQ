'use client';
import { useActionState, useCallback, useId, useEffect, useLayoutEffect, useOptimistic, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { addTask, changePassword, checkTeamProgressAlerts, deleteTask, markMessages, noteTask, punch, rateTask, reactTask, removeAvatar, sendMessage, sendTeamMessage, setAvatar, signIn, signOut, withdrawMessage } from '@/app/actions';
import { dur, fmtTime } from '@/lib/format';
import type { ActionResult, Message, Task } from '@/lib/types';
import { Avatar, Icon } from './views';

/* ---------------- toasts ---------------- */
type ToastMsg = { id: number; text: string; bad: boolean; leaving?: boolean };
export const Spinner = () => <span className="spinner" aria-hidden="true" />;
export const toast = (text: string, bad = false) => window.dispatchEvent(new CustomEvent('synq-toast', { detail: { text, bad } }));
export function Toaster() {
  const [list, setList] = useState<ToastMsg[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const { text, bad } = (e as CustomEvent).detail;
      const id = Date.now() + Math.random();
      setList((l) => [...l.slice(-2), { id, text, bad }]);
      const life = bad ? 6000 : 3200;
      setTimeout(() => setList((l) => l.map((t) => (t.id === id ? { ...t, leaving: true } : t))), life);
      setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), life + 220);
    };
    window.addEventListener('synq-toast', on);
    return () => window.removeEventListener('synq-toast', on);
  }, []);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => <div key={t.id} className={`toast${t.bad ? ' bad' : ''}${t.leaving ? ' leaving' : ''}`}>{t.text}</div>)}
    </div>
  );
}

/** Runs a server action in a transition and reports the result as a toast. */
function useRun() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>, onFail?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (!r.ok) { toast(r.error, true); onFail?.(); } else if (r.message) toast(r.message);
      } catch {
        toast('Something went wrong. Check your connection and try again.', true);
        onFail?.();
      }
    });
  return [pending, run] as const;
}

/* ---------------- sign in ---------------- */
export function LoginForm({ area }: { area: 'main' | 'admin' | 'intern' | 'client' }) {
  const [state, action, pending] = useActionState(signIn.bind(null, area), null);
  const user = useRef<HTMLInputElement>(null);
  const [showPw, setShowPw] = useState(false);
  const pwId = useId();
  // Focus the username on desktop only: on a phone it would throw the keyboard over the screen on arrival.
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) user.current?.focus(); }, []);
  // A refused sign-in: no arrival animation, and the card shakes its head once.
  useEffect(() => {
    if (!state || state.ok) return;
    delete document.documentElement.dataset.arrive;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.querySelector('.auth-card')?.animate(
        { transform: ['none', 'translateX(-10px)', 'translateX(8px)', 'translateX(-5px)', 'translateX(3px)', 'none'] },
        { duration: 420, easing: 'ease-out' },
      );
    }
  }, [state]);
  // Tell the dashboard it is being arrived at (see <Arrival/>), and where the logo flies from.
  const arrive = () => {
    const r = document.querySelector('.auth-hero .logo')?.getBoundingClientRect();
    try { if (r) sessionStorage.setItem('synq-logo-from', JSON.stringify({ x: r.left, y: r.top, w: r.width })); } catch {}
    document.documentElement.dataset.arrive = '';
  };
  return (
    <form action={action} onSubmit={arrive} className="login-form">
      <label className="field">
        <span>Username</span>
        <input ref={user} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required />
      </label>
      {/* a div, not a label: the eye button can't sit inside the password's label */}
      <div className="field">
        <span><label htmlFor={pwId}>Password</label></span>
        <span className="pw-wrap">
          <input id={pwId} name="password" type={showPw ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
          {/* mousedown kept from the button, so the cursor stays in the password while it toggles */}
          <button type="button" className="pw-eye" onMouseDown={(e) => e.preventDefault()} onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw} aria-controls={pwId}>
            <Icon name={showPw ? 'eye-off' : 'eye'} size={19} />
          </button>
        </span>
      </div>
      {state && !state.ok && <p className="form-error" role="alert">{state.error}</p>}
      <button className="btn dark wide" disabled={pending} aria-busy={pending}>{pending ? <><Spinner />Signing in…</> : <>Sign in<Icon name="arrow" size={16} /></>}</button>
    </form>
  );
}

/* ---------------- top bar pills ---------------- */
export function LiveClock({ tz }: { tz: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  const time = now.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
  const day = now.toLocaleDateString('en-US', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <span className="pill outline clock" suppressHydrationWarning>
      <span className="circle xs dark"><Icon name="clock" size={14} /></span>
      <b suppressHydrationWarning>{time}</b><span className="muted" suppressHydrationWarning>{day}</span>
    </span>
  );
}

const THEME_BG = { light: '#e6e6e9', dark: '#09090a' } as const;
const setThemeColor = (t: keyof typeof THEME_BG) => document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.setAttribute('content', THEME_BG[t]); m.removeAttribute('media'); });

/** Lets a modal play its exit animation before it unmounts. */
export function useModalClose(onClose: () => void) {
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => { setClosing(true); setTimeout(onClose, 180); }, [onClose]);
  return [closing, close] as const;
}

export function Modal({ title, onClose, closing = false, className = '', children }: { title: string; onClose: () => void; closing?: boolean; className?: string; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className={`modal-bg${closing ? ' closing' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="circle sm" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

type Theme = keyof typeof THEME_BG;
/** What the person picked: a fixed theme, or "auto", the phone's own light or dark (the head script follows it live). */
type ThemeMode = Theme | 'auto';
const currentTheme = (): Theme => (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
const savedMode = (): ThemeMode => { try { const s = localStorage.getItem('synq-theme'); return s === 'dark' || s === 'light' ? s : 'auto'; } catch { return 'auto'; } };
const phoneTheme = (): Theme => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

/** Switches theme: the next one pours out of (x, y) as a circle with a soft, feathered edge while the old one sinks back. */
function switchTheme(mode: ThemeMode, x: number, y: number) {
  const root = document.documentElement;
  const next = mode === 'auto' ? phoneTheme() : mode;
  try { if (mode === 'auto') localStorage.removeItem('synq-theme'); else localStorage.setItem('synq-theme', mode); } catch {}
  if (currentTheme() === next) return;
  const apply = () => {
    root.dataset.theme = next;
    setThemeColor(next);
  };
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return apply();
  const feather = 120;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)) + feather;
  const soft = 'registerProperty' in CSS; // the feathered edge animates a registered custom property
  root.style.setProperty('--tx', `${x}px`);
  root.style.setProperty('--ty', `${y}px`);
  root.classList.add('theme-switching', soft ? 'theme-soft' : 'theme-hard');
  const vt = document.startViewTransition(apply);
  const timing = { duration: 900, easing: 'cubic-bezier(.65,0,.25,1)', fill: 'both' as const };
  vt.ready.then(() => {
    root.animate(soft ? { '--tr': ['0px', `${r}px`] } : { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { ...timing, pseudoElement: '::view-transition-new(root)' });
    root.animate({ transform: ['scale(1)', 'scale(0.97)'], filter: ['brightness(1)', next === 'dark' ? 'brightness(0.82)' : 'brightness(1.06)'] },
      { ...timing, pseudoElement: '::view-transition-old(root)' });
  }).catch(() => {});
  vt.finished.finally(() => root.classList.remove('theme-switching', 'theme-soft', 'theme-hard'));
}

// Live theme for components that need it in markup (aria-checked); position and colour come from CSS, so nothing flashes.
const watchTheme = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => mo.disconnect();
};
const useTheme = () => useSyncExternalStore(watchTheme, currentTheme, () => 'light' as Theme);

/** The theme switch in the top bar: a pill whose knob slides sun → moon. The same choice lives in Settings. */
export function ThemeToggle() {
  const dark = useTheme() === 'dark';
  const flip = (e: React.MouseEvent<HTMLButtonElement>) => {
    const k = e.currentTarget.querySelector('.ts-knob')!.getBoundingClientRect();
    const x = dark ? k.left - 18 : k.right + 18; // the new theme pours from where the knob lands
    switchTheme(dark ? 'light' : 'dark', x, k.top + k.height / 2);
  };
  return (
    <button type="button" className="theme-switch" role="switch" aria-checked={dark} onClick={flip} aria-label="Dark mode" title={dark ? 'Switch to light' : 'Switch to dark'}>
      <span className="ts-track" aria-hidden="true"><Icon name="sun" size={14} /><Icon name="moon" size={14} /></span>
      <span className="ts-knob" aria-hidden="true"><span className="ico-sun"><Icon name="sun" size={15} /></span><span className="ico-moon"><Icon name="moon" size={14} /></span></span>
    </button>
  );
}

/** The Settings tab at the foot of the sidebar (a tab in the phone bar): profile, appearance, password, sign out. */
/** `pictures`: false for a client, who has no profile picture. */
export function Settings({ userId, name, role, username, avatar, pictures = true }: { userId: string; name: string; role: string; username: string; avatar: string | null; pictures?: boolean }) {
  const [open, setOpen] = useState(false);
  const [photo, setPhoto] = useState(false);
  useEffect(() => { setThemeColor(currentTheme()); }, []);
  return (
    <>
      <button type="button" className={`side-link side-settings${open ? ' open' : ''}`} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} title="Settings">
        <Icon name="settings" size={20} /><span className="side-label">Settings</span><span className="side-short" aria-hidden="true">Settings</span>
      </button>
      {open && <SettingsSheet name={name} role={role} username={username} avatar={avatar} onPhoto={pictures ? () => { setOpen(false); setPhoto(true); } : undefined} onClose={() => setOpen(false)} />}
      {photo && <AvatarEditor userId={userId} name={name} current={avatar} onClose={() => setPhoto(false)} />}
    </>
  );
}

function SettingsSheet({ name, role, username, avatar, onPhoto, onClose }: { name: string; role: string; username: string; avatar: string | null; onPhoto?: () => void; onClose: () => void }) {
  const [closing, close] = useModalClose(onClose);
  const [theme, setTheme] = useState<ThemeMode>(savedMode);
  const [pw, setPw] = useState(false);
  const pick = (t: ThemeMode) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    setTheme(t);
    switchTheme(t, b.left + b.width / 2, b.top + b.height / 2);
  };
  return (
    <Modal title="Settings" onClose={close} closing={closing} className="settings">
      <section className="set-profile">
        {onPhoto ? (
          <button type="button" className="set-avatar" onClick={onPhoto} aria-label={avatar ? 'Change profile picture' : 'Add profile picture'}>
            <Avatar name={name} size={64} src={avatar} /><span className="set-cam"><Icon name="camera" size={14} /></span>
          </button>
        ) : <span className="set-avatar"><Avatar name={name} size={64} src={avatar} /></span>}
        <span className="set-who"><b>{name}</b><span>{role} · @{username}</span></span>
      </section>

      <section className="set-group">
        <h3>Appearance</h3>
        <div className="theme-pick" role="radiogroup" aria-label="Theme">
          {(['auto', 'light', 'dark'] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} className={`theme-tile ${t}`} onClick={pick(t)}>
              {t === 'auto'
                ? <span className="tile-art" aria-hidden="true"><span className="tile-half light"><i /><i /><i /></span><span className="tile-half dark"><i /><i /><i /></span></span>
                : <span className="tile-art" aria-hidden="true"><i /><i /><i /></span>}
              <span className="tile-name">{{ auto: 'Match phone', light: 'Light', dark: 'Dark' }[t]}<span className="tile-tick"><Icon name="check" size={12} /></span></span>
            </button>
          ))}
        </div>
      </section>

      <section className="set-group">
        <h3>Account</h3>
        <div className="set-rows">
          {onPhoto && <button type="button" className="set-row" onClick={onPhoto}><Icon name="camera" size={18} /><span>Profile picture</span><span className="set-hint">{avatar ? 'Change' : 'Add'}</span></button>}
          <button type="button" className="set-row" onClick={() => setPw(!pw)} aria-expanded={pw}><Icon name="key" size={18} /><span>Password</span><span className="set-hint">{pw ? 'Cancel' : 'Change'}</span></button>
          {pw && <PasswordForm onDone={() => setPw(false)} />}
        </div>
      </section>

      <form action={signOut}><button className="btn ghost wide"><Icon name="logout" size={16} />Sign out</button></form>
    </Modal>
  );
}

function PasswordForm({ onDone }: { onDone: () => void }) {
  const [pending, run] = useRun();
  const [err, setErr] = useState('');
  return (
    <form className="stack-form set-pw" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (f.get('next') !== f.get('again')) return setErr('The new passwords do not match.');
      setErr('');
      run(async () => {
        const r = await changePassword(String(f.get('current')), String(f.get('next')));
        if (r.ok) onDone();
        return r;
      });
    }}>
      <label className="field"><span>Current password</span><input name="current" type="password" autoComplete="current-password" required autoFocus /></label>
      <label className="field"><span>New password</span><input name="next" type="password" autoComplete="new-password" minLength={8} required /></label>
      <label className="field"><span>Repeat new password</span><input name="again" type="password" autoComplete="new-password" minLength={8} required /></label>
      {err && <p className="form-error" role="alert">{err}</p>}
      <button className="btn dark" disabled={pending} aria-busy={pending}>{pending ? <><Spinner />Saving…</> : 'Update password'}</button>
    </form>
  );
}

/* ---------------- punch ---------------- */
/** The single punch button. Times are stamped by the database, never typed in. */
export function PunchButton({ state, since, tz, big = false, again = false }: { state: 'out' | 'in' | 'done'; since?: string; tz: string; big?: boolean; again?: boolean }) {
  const [pending, run] = useRun();
  const [confirming, setConfirming] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (state !== 'in') return;
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, [state]);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  if (state === 'done') {
    return <span className={`pill dark punch done${big ? ' big' : ''}`}><span className="circle xs light"><Icon name="clock" size={14} /></span>Done for today</span>;
  }
  const click = () => {
    if (state === 'in' && !confirming) return setConfirming(true);
    setConfirming(false);
    run(() => punch(state === 'out' ? 'in' : 'out'));
  };
  const label = pending ? (state === 'out' ? 'Punching in…' : 'Punching out…')
    : state === 'out' ? (again ? 'Punch in again' : 'Punch in')
    : confirming ? 'Tap again to punch out'
    : `Punch out`;
  return (
    <button type="button" className={`pill dark punch${state === 'in' ? ' live' : ''}${confirming ? ' confirm' : ''}${big ? ' big' : ''}`} onClick={click} disabled={pending}
      aria-label={state === 'in' && since ? `${label}. Working since ${fmtTime(since, tz)}` : label}>
      <span className="circle xs light">{pending ? <Spinner /> : <Icon name="power" size={14} />}</span>
      <span key={label} className="swap">{label}</span>
      {state === 'in' && since && !confirming && <span className="punch-timer" suppressHydrationWarning>{dur(now - Date.parse(since))}</span>}
    </button>
  );
}

/* ---------------- tasks ---------------- */
function StarInput({ task }: { task: Task }) {
  const [pending, run] = useRun();
  const [value, setValue] = useState(task.rating);
  const [hover, setHover] = useState(0);
  const [seen, setSeen] = useState(task.rating);
  if (seen !== task.rating) { setSeen(task.rating); setValue(task.rating); } // server sent a new rating
  const set = (n: number) => {
    const next = n === value ? null : n; // clicking the current star again clears it
    const prev = value;
    setValue(next);
    run(() => rateTask(task.id, next), () => setValue(prev));
  };
  return (
    <span className={`stars${pending ? ' busy' : ''}`} role="radiogroup" aria-label={`Rate “${task.title}”`} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
          className={n <= (hover || value || 0) ? 'on' : ''} onMouseEnter={() => setHover(n)} onClick={() => set(n)}>
          <Icon name="star" size={17} />
        </button>
      ))}
    </span>
  );
}

function NoteEditor({ task, onDone }: { task: Task; onDone: () => void }) {
  const [pending, run] = useRun();
  const [text, setText] = useState(task.feedback ?? '');
  return (
    <form className="note-edit" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await noteTask(task.id, text); if (r.ok) onDone(); return r; }); }}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2} placeholder="Feedback for this task (optional)" autoFocus />
      <div className="row-gap">
        <button className="btn dark sm" disabled={pending}>Save note</button>
        <button type="button" className="btn ghost sm" onClick={onDone}>Cancel</button>
      </div>
    </form>
  );
}

function TaskRow({ task, mode, canDelete, canReact, meta }: { task: Task; mode: 'lead' | 'self' | 'view'; canDelete: boolean; canReact: boolean; meta?: ReactNode }) {
  const [pending, run] = useRun();
  const [noting, setNoting] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const remove = () => {
    setLeaving(true); // collapse right away; the row comes back if the server says no
    run(() => deleteTask(task.id), () => setLeaving(false));
  };
  return (
    <li className={`task${pending && !leaving ? ' busy' : ''}${leaving ? ' leaving' : ''}`}>
      <div className="task-inner">
      <div className="task-main">
        <span className="task-dot" aria-hidden="true" />
        <span className="task-title">{meta && <span className="task-meta">{meta}</span>}{task.title}</span>
        {mode === 'lead' ? <StarInput task={task} />
          : task.rating != null ? <span className="stars static" aria-label={`${task.rating} of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= task.rating! ? 'on' : ''}><Icon name="star" size={15} /></span>)}</span>
          : <span className="task-wait">{mode === 'view' ? 'Not rated' : 'Awaiting rating'}</span>}
        {canReact ? <CeoReact task={task} /> : <CeoMark task={task} />}
        <span className="task-actions">
          {mode === 'lead' && <button type="button" className="icon-btn" onClick={() => setNoting(!noting)} aria-label="Add or edit note" title="Note"><Icon name="note" size={16} /></button>}
          {canDelete && (confirmDel
            ? <button type="button" className="btn dark sm pop" onClick={remove} onBlur={() => setConfirmDel(false)} autoFocus>Delete?</button>
            : <button type="button" className="icon-btn" onClick={() => setConfirmDel(true)} aria-label={`Delete “${task.title}”`} title="Delete"><Icon name="trash" size={16} /></button>)}
        </span>
      </div>
      {noting ? <NoteEditor task={task} onDone={() => setNoting(false)} />
        : task.feedback && <p className="task-note"><Icon name="note" size={13} /> {task.feedback}</p>}
      </div>
    </li>
  );
}

/** One person's task for one day: a single detailed write-up (older days may hold several short ones). */
export function TaskBoard({ userId, date, tasks, mode, meId, canAdd, deletable, placeholder, canReact = false }: {
  userId: string; date: string; tasks: Task[]; mode: 'lead' | 'self' | 'view'; meId: string; canAdd: boolean;
  deletable: 'all' | 'own-unrated' | 'none'; placeholder?: string; canReact?: boolean;
}) {
  const [draft, setDraft] = useState('');
  const [pending, run] = useRun();
  // New tasks show instantly while the server saves them.
  const [shown, addShown] = useOptimistic(tasks, (list: Task[], title: string) => [...list, {
    id: -Date.now(), user_id: userId, date, title, created_by: meId, created_by_name: null,
    rating: null, feedback: null, rated_by_name: null, rated_at: null, ceo_reaction: null, ceo_reacted_by_name: null,
  }]);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    run(() => { addShown(text); return addTask(userId, date, text); }, () => setDraft((d) => d || text)); // give the text back if saving failed
  };
  return (
    <>
      {shown.length ? (
        <ul className="tasks">
          {shown.map((t) => t.id < 0 ? (
            <li key={t.id} className="task saving"><div className="task-inner"><div className="task-main">
              <span className="task-dot" aria-hidden="true" /><span className="task-title">{t.title}</span><span className="task-wait"><Spinner /> Saving</span>
            </div></div></li>
          ) : (
            <TaskRow key={t.id} task={t} mode={mode} canReact={canReact}
              canDelete={deletable === 'all' || (deletable === 'own-unrated' && t.created_by === meId && t.rating == null)} />
          ))}
        </ul>
      ) : <p className="empty sm">No task yet{canAdd ? ' — write today’s below.' : '.'}</p>}
      {canAdd && !shown.length && ( // one task per person per day, written in detail
        <form className="task-add" onSubmit={submit}>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={5000} rows={4} aria-label="Today's task"
            placeholder={placeholder ?? 'Describe the work in detail: what you did, links, results. Ctrl/⌘ + Enter to post'}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit(); }} />
          <button className="circle dark sm" aria-label="Post task" disabled={pending || !draft.trim()}><Icon name="plus" size={16} /></button>
        </form>
      )}
    </>
  );
}

/** A lead's to-rate list: every unrated task from the team across recent days, rated in place. Rated rows drop out on refresh. */
export function RateQueue({ items }: { items: { task: Task; who: string; when: string }[] }) {
  if (!items.length) return <p className="all-clear"><Icon name="check" size={16} />Everything is rated. Nice work.</p>;
  return (
    <ul className="tasks">
      {items.map(({ task, who, when }) => (
        <TaskRow key={task.id} task={task} mode="lead" canDelete={false} canReact={false} meta={<><b>{who}</b> · {when}</>} />
      ))}
    </ul>
  );
}

export function PrintButton() {
  return <button type="button" className="pill outline" onClick={() => window.print()}><span className="circle xs dark"><Icon name="print" size={14} /></span>Print</button>;
}

/* ---------------- CEO feedback ---------------- */
/** What the task's owner and their lead see: a small mark when the CEO reacted. */
export function CeoMark({ task }: { task: Task }) {
  if (!task.ceo_reaction) return null;
  const liked = task.ceo_reaction === 1;
  return (
    <span className={`ceo-mark${liked ? ' liked' : ''}`} title={`${liked ? 'Liked' : 'Disliked'} by ${task.ceo_reacted_by_name ?? 'the CEO'}`}>
      <Icon name={liked ? 'up' : 'down'} size={13} />{liked ? 'CEO liked' : 'CEO disliked'}
    </span>
  );
}

/** The CEO's like / dislike. Tapping the active one again clears it. Shows instantly, rolls back if saving fails. */
export function CeoReact({ task }: { task: Task }) {
  const [pending, run] = useRun();
  const [value, setValue] = useState(task.ceo_reaction);
  const [seen, setSeen] = useState(task.ceo_reaction);
  if (seen !== task.ceo_reaction) { setSeen(task.ceo_reaction); setValue(task.ceo_reaction); }
  const set = (n: 1 | -1) => {
    const next = value === n ? null : n;
    const prev = value;
    setValue(next);
    run(() => reactTask(task.id, next), () => setValue(prev));
  };
  return (
    <span className={`react${pending ? ' busy' : ''}`} role="group" aria-label={`CEO reaction to “${task.title}”`}>
      <button type="button" className={value === 1 ? 'on up' : 'up'} aria-pressed={value === 1} onClick={() => set(1)} title="Like"><Icon name="up" size={15} /></button>
      <button type="button" className={value === -1 ? 'on down' : 'down'} aria-pressed={value === -1} onClick={() => set(-1)} title="Dislike"><Icon name="down" size={15} /></button>
    </span>
  );
}

/** CEO or lead → one person (or a lead → their whole team): a to-do they must finish, or a note. */
export function MessageComposer({ toId, toName }: { toId: string | null; toName: string }) {
  const [pending, run] = useRun();
  const [kind, setKind] = useState<'todo' | 'note'>('todo');
  const [body, setBody] = useState('');
  const first = toId ? toName.split(' ')[0] : toName; // toId null = the lead's whole team
  return (
    <form className="composer" onSubmit={(e) => {
      e.preventDefault();
      const text = body.trim();
      if (!text) return;
      run(async () => { const r = await (toId ? sendMessage(toId, kind, text) : sendTeamMessage(kind, text)); if (r.ok) setBody(''); return r; });
    }}>
      <div className="seg wide" role="radiogroup" aria-label="Message type">
        {(['todo', 'note'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
            {k === 'todo' ? 'To-do' : 'Note'}
          </button>
        ))}
      </div>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={3} required
        placeholder={kind === 'todo' ? `${first}, please complete…` : `A note for ${first}…`} aria-label={`Message to ${toName}`} />
      <button className="btn dark" disabled={pending || !body.trim()}>
        {pending ? <><Spinner /> Sending…</> : <><Icon name="send" size={16} />Send to {first}</>}
      </button>
    </form>
  );
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

/** The CEO's view of what was sent to one person, with live status. */
export function SentMessages({ items }: { items: Message[] }) {
  const [pending, run] = useRun();
  if (!items.length) return <p className="empty sm">Nothing sent yet.</p>;
  return (
    <ul className="inbox">
      {items.map((m) => (
        <li key={m.id} className={`msg ${m.kind}`}>
          <div className="msg-top">
            <span className={`chip${m.kind === 'todo' ? ' solid' : ''}`}>{m.kind === 'todo' ? 'To-do' : 'Note'}</span>
            <span className="msg-status">{m.done_at ? <><Icon name="check" size={13} />{m.kind === 'todo' ? 'Done' : 'Read'}</> : m.read_at ? 'Seen' : 'Sent'}</span>
            <span className="muted sm" suppressHydrationWarning>{ago(m.created_at)}</span>
            {!m.done_at && <button type="button" className="icon-btn" disabled={pending} onClick={() => run(() => withdrawMessage(m.id))} aria-label="Withdraw message" title="Withdraw"><Icon name="trash" size={15} /></button>}
          </div>
          <p className="msg-body">{m.body}</p>
        </li>
      ))}
    </ul>
  );
}

/** Recipient's dashboard card: every open to-do and note (from the CEO or their lead). */
export function InboxCard({ items }: { items: Message[] }) {
  const [pending, run] = useRun();
  const [leaving, setLeaving] = useState<number[]>([]);
  const finish = (id: number) => {
    setLeaving((l) => [...l, id]);
    run(() => markMessages([id], true), () => setLeaving((l) => l.filter((x) => x !== id)));
  };
  if (!items.length) return null;
  const todos = items.filter((m) => m.kind === 'todo').length;
  return (
    <section className="card ink inbox-card span-all" id="from-ceo">
      <div className="card-head">
        <h2><Icon name="bell" size={18} /> Messages</h2>
        <span className="muted">{todos ? `${todos} to-do${todos > 1 ? 's' : ''}` : 'Notes'}</span>
      </div>
      <ul className="inbox">
        {items.map((m) => (
          <li key={m.id} className={`msg ${m.kind}${leaving.includes(m.id) ? ' leaving' : ''}${m.read_at ? '' : ' fresh'}`}>
            <div className="msg-inner">
              <div className="msg-top">
                <span className={`chip${m.kind === 'todo' ? ' solid' : ''}`}>{m.kind === 'todo' ? 'To-do' : 'Note'}</span>
                <span className="muted sm" suppressHydrationWarning>{m.from_name ?? 'Synq'} · {ago(m.created_at)}</span>
              </div>
              <p className="msg-body">{m.body}</p>
              <button type="button" className="btn sm light" disabled={pending && leaving.includes(m.id)} onClick={() => finish(m.id)}>
                <Icon name="check" size={15} />{m.kind === 'todo' ? 'Mark done' : 'Got it'}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Project, attendance and manager notifications, refreshed while the app is visible. */
export function Notifier({ initial }: { initial: Message[] }) {
  const router = useRouter();
  const [shown, setShown] = useState<(Message & { leaving?: boolean })[]>(initial);
  const known = useRef(new Set(initial.map((m) => m.id)));
  useEffect(() => {
    let busy = false;
    const poll = async () => {
      if (document.hidden || !navigator.onLine || busy) return;
      busy = true;
      try {
        await checkTeamProgressAlerts();
        const res = await fetch('/api/inbox', { cache: 'no-store' });
        if (!res.ok) return;
        const fresh = (await res.json() as Message[]).filter((m) => !known.current.has(m.id));
        if (!fresh.length) return;
        fresh.forEach((m) => known.current.add(m.id));
        setShown((s) => [...fresh, ...s]);
        router.refresh(); // the dashboard card picks them up too
      } catch { /* offline: try again next tick */ }
      finally { busy = false; }
    };
    void poll();
    const t = setInterval(poll, 30000); // 30 s, and only while the tab is visible: easy on free-tier limits
    document.addEventListener('visibilitychange', poll);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', poll); };
  }, [router]);
  const dismiss = (id: number) => {
    setShown((s) => s.map((m) => (m.id === id ? { ...m, leaving: true } : m)));
    setTimeout(() => setShown((s) => s.filter((m) => m.id !== id)), 220);
    markMessages([id], false).catch(() => {}); // seen; the dashboard card keeps it until done
  };
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false); // portals need the browser
  if (!mounted || !shown.length) return null;
  return createPortal(
    <div className="notices" role="region" aria-label="Notifications" aria-live="polite">
      {shown.slice(0, 3).map((m) => (
        <div key={m.id} className={`notice${m.leaving ? ' leaving' : ''}`} role="status">
          <div className="notice-top">
            <span className="circle xs light"><Icon name="bell" size={14} /></span>
            <b>{m.kind === 'todo' ? 'New to-do' : 'New note'} from {m.from_name ?? 'Synq'}</b>
            <button type="button" className="icon-btn" onClick={() => dismiss(m.id)} aria-label="Dismiss"><Icon name="x" size={15} /></button>
          </div>
          <p>{m.body}</p>
          <div className="notice-actions">
            <a className="btn sm light" href="#from-ceo" onClick={() => dismiss(m.id)}>View</a>
            <button type="button" className="btn sm ghost-ink" onClick={() => dismiss(m.id)}>Got it</button>
          </div>
        </div>
      ))}
      {shown.length > 3 && <span className="notice-more">+{shown.length - 3} more on your dashboard</span>}
    </div>,
    document.body,
  );
}

/** Moves the glass sheen under the pointer (desktop only, off for reduced motion). One listener for the whole app. */
export function GlassLight() {
  useEffect(() => {
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0, x = 0, y = 0, el: HTMLElement | null = null;
    // Keep pointer coordinates outside React-owned attributes. A pointer can move
    // while a streamed page is still waiting to hydrate.
    const sheetElement = document.createElement('style');
    document.head.appendChild(sheetElement);
    const sheet = sheetElement.sheet;
    let previous: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      el = (e.target as Element | null)?.closest?.('.card, .side, .auth-card') as HTMLElement | null;
      x = e.clientX; y = e.clientY;
      if (raf || !el) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!el || !sheet) return;
        const r = el.getBoundingClientRect();
        if (previous !== el) {
          const parts: string[] = [];
          let node: Element | null = el;
          while (node && node !== document.body && node.parentElement) {
            parts.unshift(`:nth-child(${Array.prototype.indexOf.call(node.parentElement.children, node) + 1})`);
            node = node.parentElement;
          }
          if (sheet.cssRules.length) sheet.deleteRule(0);
          sheet.insertRule(`body > ${parts.join(' > ')} {}`, 0);
          previous = el;
        }
        const rule = sheet.cssRules[0] as CSSStyleRule;
        rule.style.setProperty('--mx', `${x - r.left}px`);
        rule.style.setProperty('--my', `${y - r.top}px`);
      });
    };
    document.addEventListener('pointermove', move, { passive: true });
    return () => { document.removeEventListener('pointermove', move); cancelAnimationFrame(raf); sheetElement.remove(); };
  }, []);
  return null;
}

/** Lifts the loading screen (components/splash.tsx) once the intro has played and the page has arrived and is
 *  interactive (it renders inside the root Suspense, so it mounts with the page), or at once on a tap or key press. */
export function SplashGate() {
  const path = usePathname();
  useEffect(() => {
    const html = document.documentElement;
    if (html.dataset.splash !== 'on' || path === '/') return; // "/" is only the launch screen: hold until the real page
    // the splash's failsafe animation started at its first paint, so its clock is the intro's clock
    const shown = Number(document.querySelector('.splash')?.getAnimations?.()[0]?.currentTime) || 0;
    const intro = matchMedia('(prefers-reduced-motion: reduce)').matches ? 900 : 2700;
    let timer = 0, done = 0;
    const off = () => { removeEventListener('pointerdown', lift); removeEventListener('keydown', lift); };
    function lift() {
      clearTimeout(timer); off();
      html.dataset.splash = 'out';
      done = window.setTimeout(() => { html.dataset.splash = 'done'; }, 600);
    }
    timer = window.setTimeout(lift, Math.max(0, intro - shown));
    addEventListener('pointerdown', lift);
    addEventListener('keydown', lift);
    return () => { clearTimeout(timer); clearTimeout(done); off(); };
  }, [path]);
  return null;
}

/** "/" is the home-screen app's start page and is static, so the CDN serves it at once and the splash paints with no
 *  wait on the server. It then opens the person's real page in place, which loads while the intro plays. */
export function OpenApp() {
  const router = useRouter();
  useEffect(() => {
    let home: string | null = null;
    try { home = localStorage.getItem('synq-home'); } catch {}
    router.replace(home?.startsWith('/') ? home : '/login'); // /login sends anyone signed in to their home page
  }, [router]);
  return null;
}

/** Back in the app after half a minute away (another app, a locked phone): the page reloads its data in place, so
 *  punches, approvals and messages are current without a pull-to-refresh (the home-screen app has none). */
export function RefreshOnReturn() {
  const router = useRouter();
  useEffect(() => {
    let left = 0;
    const onChange = () => {
      if (document.hidden) { left = Date.now(); return; }
      if (left && Date.now() - left > 30000 && navigator.onLine) router.refresh();
      left = 0;
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [router]);
  return null;
}

/** Remembers this person's home page on this device, for OpenApp. */
export function RememberHome({ to }: { to: string }) {
  useEffect(() => { try { localStorage.setItem('synq-home', to); } catch {} }, [to]);
  return null;
}

/** Right after signing in, the dashboard builds itself: the logo flies from the sign-in card to its place, the rail
 *  slides in and its tabs pop, the top bar drops, and the cards cascade in reading order, each one's charts drawing
 *  as it lands. Plays once per sign-in (LoginForm sets html[data-arrive]); every other page load stays as it was.
 *  Transform and opacity only, filled backwards, so the page is usable at once. */
export function Arrival() {
  useLayoutEffect(() => {
    const html = document.documentElement;
    if (html.dataset.arrive == null) return;
    delete html.dataset.arrive;
    let from: { x: number; y: number; w: number } | null = null;
    try { from = JSON.parse(sessionStorage.getItem('synq-logo-from') || 'null'); sessionStorage.removeItem('synq-logo-from'); } catch {}
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; // the CSS fades still run
    const phone = matchMedia('(max-width: 760px)').matches;
    const ease = 'cubic-bezier(0.16, 1, 0.3, 1)';
    const go = (el: Element, from: Keyframe, delay: number, duration = 640) =>
      el.animate([from, { opacity: 1, transform: 'none' }], { duration, delay, easing: ease, fill: 'backwards' });
    const all = (sel: string) => [...document.querySelectorAll(sel)];

    const side = document.querySelector('.side');
    if (side) go(side, { opacity: 0, transform: phone ? 'translateY(130%)' : 'translateX(-48px)' }, 40, 720);
    all('.side-link').forEach((el, i) => go(el, { opacity: 0, transform: 'scale(0.6)' }, (phone ? 260 : 200) + i * 45, 560));
    all('.top-left > *, .top-right > *').forEach((el, i) => go(el, { opacity: 0, transform: 'translateY(-16px)' }, 120 + i * 40, 560));

    // the cards: grid rows count as their cards, in reading order
    const tiles = all('.content > *').flatMap((el) => (/(^|\s)grid/.test(el.className) ? [...el.children] : [el]));
    tiles.forEach((tile, i) => {
      const delay = 260 + Math.min(i, 8) * 70;
      go(tile, { opacity: 0, transform: 'translateY(32px) scale(0.97)' }, delay, 680);
      // the bars, lines and timeline inside wait for their card
      for (const a of tile.getAnimations({ subtree: true })) {
        if (a instanceof CSSAnimation && a.effect && (a.effect as KeyframeEffect).target !== tile) {
          a.effect.updateTiming({ delay: Number(a.effect.getTiming().delay || 0) + delay });
        }
      }
    });

    // the logo: a copy flies from where the sign-in mark was into the rail (the rail clips, so the copy rides on top)
    const logo = document.querySelector<HTMLElement>('.side-brand > .logo');
    const to = logo?.getBoundingClientRect();
    if (logo && to?.width && from?.w) {
      const ghost = logo.cloneNode(true) as HTMLElement;
      Object.assign(ghost.style, { position: 'fixed', left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`, margin: '0', zIndex: '400', pointerEvents: 'none' });
      document.body.append(ghost);
      const dx = from.x + from.w / 2 - (to.left + to.width / 2), dy = from.y + from.w / 2 - (to.top + to.height / 2), s = from.w / to.width;
      ghost.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${s})` },
        { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 24}px) scale(${1 + (s - 1) * 0.4}) rotate(-14deg)`, offset: 0.55 },
        { transform: 'none' },
      ], { duration: 860, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' }).finished.finally(() => ghost.remove());
      logo.animate({ opacity: [0, 0] }, { duration: 860 });
    }
  }, []);
  return null;
}

/* ---------------- profile picture ---------------- */
const VIEW = 240, OUT = 256; // on-screen crop circle, saved size: sharp at every avatar size, ~15 KB, light on free-tier bandwidth

/** Pick a photo (laptop, phone gallery or camera, or drop a file), drag and zoom it into the circle, save. */
export function AvatarEditor({ userId, name, current, onClose }: { userId: string; name: string; current: string | null; onClose: () => void }) {
  const [closing, close] = useModalClose(onClose);
  const [pending, run] = useRun();
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const [over, setOver] = useState(false);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const scale = img ? (VIEW / Math.min(img.naturalWidth, img.naturalHeight)) * zoom : 1;
  const w = img ? img.naturalWidth * scale : VIEW, h = img ? img.naturalHeight * scale : VIEW;
  const clamp = (o: { x: number; y: number }, ww = w, hh = h) => ({
    x: Math.max(-(ww - VIEW) / 2, Math.min((ww - VIEW) / 2, o.x)),
    y: Math.max(-(hh - VIEW) / 2, Math.min((hh - VIEW) / 2, o.y)),
  });
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) return toast('Choose an image file.', true);
    if (f.size > 25 * 1024 * 1024) return toast('That file is over 25 MB. Pick a smaller photo.', true);
    const i = new Image();
    i.onload = () => { setImg(i); setZoom(1); setOff({ x: 0, y: 0 }); };
    i.onerror = () => toast('This browser can’t open that image. Try a JPG or PNG.', true);
    i.src = URL.createObjectURL(f);
  };
  const setZ = (z: number) => {
    if (!img) return;
    const s = (VIEW / Math.min(img.naturalWidth, img.naturalHeight)) * z;
    setZoom(z);
    setOff((o) => clamp(o, img.naturalWidth * s, img.naturalHeight * s));
  };
  const save = () => {
    if (!img) return;
    const c = document.createElement('canvas');
    c.width = c.height = OUT;
    const k = OUT / VIEW, ctx = c.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (VIEW / 2 - w / 2 + off.x) * k, (VIEW / 2 - h / 2 + off.y) * k, w * k, h * k);
    run(() => new Promise<ActionResult>((resolve) => c.toBlob(async (blob) => {
      if (!blob) return resolve({ ok: false, error: 'Could not prepare the image.' });
      const fd = new FormData();
      fd.append('file', blob, `avatar.${blob.type === 'image/webp' ? 'webp' : 'png'}`);
      const r = await setAvatar(userId, fd);
      if (r.ok) close();
      resolve(r);
    }, 'image/webp', 0.82)));
  };

  return (
    <Modal title={img ? 'Position your photo' : 'Profile picture'} onClose={close} closing={closing}>
      <div className="avatar-editor">
        <div className={`crop${img ? ' has' : ''}${over ? ' over' : ''}`} style={{ width: VIEW, height: VIEW }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}
          onPointerDown={(e) => { if (!img) return input.current?.click(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y }; }}
          onPointerMove={(e) => { const d = drag.current; if (d) setOff(clamp({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y })); }}
          onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}
          onWheel={(e) => img && setZ(Math.min(3, Math.max(1, zoom - e.deltaY / 500)))}>
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file
            <img src={img.src} alt="" draggable={false} style={{ width: w, height: h, left: VIEW / 2 - w / 2 + off.x, top: VIEW / 2 - h / 2 + off.y }} />
          ) : current ? (
            // eslint-disable-next-line @next/next/no-img-element -- current picture
            <img src={current} alt="" style={{ width: VIEW, height: VIEW, left: 0, top: 0 }} />
          ) : <Avatar name={name} size={VIEW} />}
          {!img && <span className="crop-hint"><Icon name="camera" size={22} />Tap to choose<br />or drop a photo</span>}
        </div>
        {img && (
          <label className="zoom">
            <Icon name="search" size={15} />
            <input type="range" min={1} max={3} step={0.01} value={zoom} onChange={(e) => setZ(Number(e.target.value))} aria-label="Zoom" />
          </label>
        )}
        <p className="muted sm center">{img ? 'Drag to move · scroll or slide to zoom' : 'From your laptop, phone gallery or camera. JPG, PNG, WebP or HEIC.'}</p>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        <div className="row-gap center">
          {img ? <>
            <button type="button" className="btn ghost" onClick={() => input.current?.click()} disabled={pending}>Choose another</button>
            <button type="button" className="btn dark" onClick={save} disabled={pending}>{pending ? <><Spinner />Saving…</> : 'Save picture'}</button>
          </> : <>
            {current && <button type="button" className="btn ghost" disabled={pending} onClick={() => run(async () => { const r = await removeAvatar(userId); if (r.ok) close(); return r; })}><Icon name="trash" size={16} />Remove</button>}
            <button type="button" className="btn dark" onClick={() => input.current?.click()}><Icon name="camera" size={16} />{current ? 'Choose a new photo' : 'Choose a photo'}</button>
          </>}
        </div>
      </div>
    </Modal>
  );
}
