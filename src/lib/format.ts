// Pure helpers shared by server and client components. Every time is formatted in the company timezone
// passed in, so server and browser render identical text.
import type { Division, Role, Task } from './types';

export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export const fmtTime = (iso: string | null | undefined, tz: string) =>
  iso ? new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }) : '—';
export const fmtDateLong = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtDateShort = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDateCaps = (d: string) =>
  new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).toUpperCase();
export const fmtStamp = (iso: string, tz: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: tz, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const dur = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
export const aboutHours = (ms: number) => {
  const h = ms / 36e5;
  if (h < 1) return `about ${Math.max(1, Math.round(ms / 60000))} min`;
  const r = Math.round(h);
  return `about ${r} hour${r === 1 ? '' : 's'}`;
};
/** Hours worked for a punch; open punches count up to now unless they are stale (forgotten punch-out). */
export const workedMs = (a: { punch_in: string; punch_out: string | null } | null | undefined, now = Date.now()) => {
  if (!a) return 0;
  if (a.punch_out) return Date.parse(a.punch_out) - Date.parse(a.punch_in);
  const ms = now - Date.parse(a.punch_in);
  return ms > 16 * 36e5 ? 0 : ms;
};

export const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
export const firstName = (name: string) => name.trim().split(/\s+/)[0];
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const roleLabel = (r: Role) => ({ superadmin: 'Super admin', admin: 'Admin', lead: 'Team lead', employee: 'Employee', intern: 'Intern' })[r];
/** Team members: placed in a team, rated by its lead. */
export const isMemberRole = (r: Role) => r === 'employee' || r === 'intern';
/** Everyone who punches in and logs work. */
export const isWorkerRole = (r: Role) => r === 'lead' || r === 'employee' || r === 'intern';
export const DIVISIONS: Division[] = ['tech', 'bd'];
export const divisionName = (d: Division) => ({ tech: 'Tech', bd: 'Business Development' })[d];
export const divisionShort = (d: Division) => ({ tech: 'Tech', bd: 'BD' })[d];
/** "Tech lead", "BD employee", "Tech intern", "Admin (CEO)" … */
export const personLabel = (role: Role, division: Division | null) =>
  division && isWorkerRole(role) ? `${divisionShort(division)} ${role}` : role === 'admin' ? 'Admin (CEO)' : roleLabel(role);
export const isDivision = (v: unknown): v is Division => v === 'tech' || v === 'bd';
/** Exact clock time to the second, for reports. */
export const fmtTimeExact = (iso: string | null | undefined, tz: string) =>
  iso ? new Date(iso).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '—';
export const avgRating = (tasks: Pick<Task, 'rating'>[]) => {
  const r = tasks.filter((t) => t.rating != null);
  return r.length ? r.reduce((s, t) => s + (t.rating as number), 0) / r.length : null;
};
export const greeting = (tz: string) => {
  const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};
/** Minutes since midnight of an instant, in the company timezone (for the attendance timeline). */
export const minutesOfDay = (iso: string, tz: string) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(iso));
  return Number(p.find((x) => x.type === 'hour')!.value) * 60 + Number(p.find((x) => x.type === 'minute')!.value);
};
export const attLine = (a: { punch_in: string; punch_out: string | null } | null | undefined, tz: string) =>
  !a ? 'Not punched in' : a.punch_out ? `${fmtTime(a.punch_in, tz)} – ${fmtTime(a.punch_out, tz)} · ${dur(workedMs(a))}` : `In since ${fmtTime(a.punch_in, tz)}`;
