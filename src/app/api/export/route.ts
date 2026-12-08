// CSV report: the CEO and super admin get everyone, a team lead gets their own team. One row per task (or per attendance day without tasks).
import { getClock, getMe } from '@/lib/session';
import { approvedLeave, attendanceFor, companyOverview, holidaysIn, leadTeam, tasksFor, teamMembers, wfhDaysIn } from '@/lib/data';
import type { Profile } from '@/lib/types';
import { addDays, divisionName, dur, fmtTimeExact, isDate, isDivision, leaveLabel, leaveOn, personLabel, workedMs } from '@/lib/format';

// Excel runs cells that start with = + - @ as formulas; prefix them so a task title can't inject one.
const cell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const me = await getMe();
  if (!me || (me.role !== 'admin' && me.role !== 'superadmin' && me.role !== 'lead')) return new Response('Forbidden', { status: 403 });
  const { today, tz } = await getClock();
  const url = new URL(req.url);
  const to = isDate(url.searchParams.get('to')) ? url.searchParams.get('to')! : today;
  const from = isDate(url.searchParams.get('from')) ? url.searchParams.get('from')! : addDays(to, -29);
  if (from > to || Date.parse(to) - Date.parse(from) > 366 * 864e5) return new Response('Pick a range of at most one year.', { status: 400 });

  const div = isDivision(url.searchParams.get('div')) ? (url.searchParams.get('div') as 'tech' | 'bd') : null;
  const teamOf = new Map<string, string>();
  let people: { id: string; name: string; username: string; role: Profile['role']; division: Profile['division'] }[];
  let label: string = div ?? 'all';
  if (me.role === 'lead') { // a lead only ever sees their own team
    const team = await leadTeam(me.id);
    if (!team) return new Response('You do not have a team yet.', { status: 404 });
    people = [me, ...(await teamMembers(team.id))];
    people.forEach((p) => teamOf.set(p.id, team.name));
    label = team.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'team';
  } else {
    const ov = await companyOverview(to, div);
    people = ov.everyone;
    for (const t of ov.teams) {
      if (t.lead) teamOf.set(t.lead.id, t.name);
      for (const m of t.members) teamOf.set(m.id, t.name);
    }
  }
  const ids = people.map((p) => p.id);
  const [tasks, att, leave, company] = await Promise.all([tasksFor(ids, from, to), attendanceFor(ids, from, to), approvedLeave(ids, from, to), holidaysIn(from, to)]);
  const holidayOn = new Map(company.filter((h) => h.kind === 'holiday').map((h) => [h.day, h.name]));
  const wfh = wfhDaysIn(company);
  const attOf = new Map(att.map((a) => [`${a.user_id}|${a.date}`, a]));
  const lines = [['Date', 'Name', 'Username', 'Division', 'Position', 'Team', 'Status', 'Punch in', 'Punch out', 'Hours worked', 'Task', 'Added by', 'Stars', 'Comment', 'Rated by', 'CEO reaction']];
  const seen = new Set<string>();
  for (const p of people) {
    const base = (d: string) => {
      const a = attOf.get(`${p.id}|${d}`), off = leaveOn(leave, p.id, d, wfh), hol = holidayOn.get(d);
      const status = [a ? 'Present' : off ? '' : hol ? 'Holiday' : 'Absent', off ? leaveLabel(off) : '', a?.corrected_at ? 'Corrected' : ''].filter(Boolean).join(' · ');
      return [d, p.name, p.username, p.division ? divisionName(p.division) : '', personLabel(p.role, p.division), teamOf.get(p.id) ?? '', status,
        a ? fmtTimeExact(a.punch_in, tz) : '', a?.punch_out ? fmtTimeExact(a.punch_out, tz) : a ? (d === today ? 'Still working' : 'No punch-out') : '', a?.punch_out ? dur(workedMs(a)) : ''];
    };
    for (const t of tasks.filter((x) => x.user_id === p.id)) {
      seen.add(`${p.id}|${t.date}`);
      lines.push([...base(t.date), t.title, t.created_by_name ?? '', t.rating == null ? '' : String(t.rating), t.feedback ?? '', t.rated_by_name ?? '', t.ceo_reaction === 1 ? 'Liked' : t.ceo_reaction === -1 ? 'Disliked' : '']);
    }
    for (const a of att.filter((x) => x.user_id === p.id && !seen.has(`${p.id}|${x.date}`))) { seen.add(`${p.id}|${a.date}`); lines.push([...base(a.date), '', '', '', '', '', '']); }
    // days off with no punch and no task still get a row, so the sheet shows leave or WFH rather than a gap
    for (const l of [...leave.filter((x) => x.user_id === p.id), ...[...wfh].map((d) => ({ starts_on: d, ends_on: d }))]) {
      for (let d = l.starts_on < from ? from : l.starts_on; d <= l.ends_on && d <= to; d = addDays(d, 1)) {
        if (!seen.has(`${p.id}|${d}`)) { seen.add(`${p.id}|${d}`); lines.push([...base(d), '', '', '', '', '', '']); }
      }
    }
  }
  const body = [lines[0], ...lines.slice(1).sort((a, b) => b[0].localeCompare(a[0]) || a[1].localeCompare(b[1]))]
    .map((r) => r.map(cell).join(',')).join('\r\n');
  return new Response('﻿' + body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="synq-${label}-${from === to ? from : `${from}-to-${to}`}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}
