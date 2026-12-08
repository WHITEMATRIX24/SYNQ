import type { Metadata } from 'next';
import Link from 'next/link';
import { getClock, requireRole } from '@/lib/session';
import { companyOverview, tasksFor } from '@/lib/data';
import { DIVISIONS, avgRating, divisionName, dur, fmtDateLong, fmtStamp, fmtTimeExact, isDate, isDivision, leaveLabel, personLabel, plural, workedMs } from '@/lib/format';
import type { Division, Task } from '@/lib/types';
import { CeoReact, PrintButton } from '@/components/client';
import { Avatar, DivisionBadge, Icon, PageHead, Segmented, Stars, Stat, rating, withQuery } from '@/components/views';

export const metadata: Metadata = { title: 'Daily report' };

type Row = Awaited<ReturnType<typeof companyOverview>>['everyone'][number];

export default async function ReportPage({ searchParams }: PageProps<'/report'>) {
  await requireRole('admin', 'superadmin');
  const { today, tz } = await getClock();
  const sp = await searchParams;
  const date = isDate(sp.date) && sp.date <= today ? sp.date : today;
  const div = isDivision(sp.div) ? sp.div : null;
  // the day's tasks load alongside the overview, for everybody, then narrow to the people it shows
  const [ov, dayTasks] = await Promise.all([companyOverview(date, div), tasksFor(null, date, date)]);
  const listed = new Set(ov.everyone.map((p) => p.id));
  const tasks = dayTasks.filter((t) => listed.has(t.user_id));
  const tasksOf = (id: string) => tasks.filter((t) => t.user_id === id);
  const now = Date.now();
  const hours = ov.everyone.reduce((s, p) => s + workedMs(p.attendance, now), 0);
  const dateQ = date === today ? null : date;

  const person = (p: Row, lead = false) => {
    const a = p.attendance;
    const mine = tasksOf(p.id);
    const missed = a && !a.punch_out && (date < today || now - Date.parse(a.punch_in) > 16 * 36e5);
    return (
      <tr key={p.id} className={!a ? (p.leave || ov.holiday ? 'off' : 'absent') : undefined}>
        <td>
          <Link href={`/people/${p.id}`} className="person-cell"><Avatar name={p.name} size={32} src={p.avatar_url} />
            <span><b>{p.name}</b><span className="muted">{lead ? 'Team lead' : personLabel(p.role, p.division)}</span></span></Link>
        </td>
        <td className="num">{a ? <>{fmtTimeExact(a.punch_in, tz)}{p.leave === 'wfh' && <> <span className="tag wfh">WFH</span></>}</>
          : p.leave ? <span className={`tag ${p.leave === 'wfh' ? 'wfh' : 'leave'}`}>{leaveLabel(p.leave)}</span>
          : ov.holiday ? <span className="tag leave">Holiday</span> : <span className="tag">Absent</span>}</td>
        <td className="num">{!a ? '—' : a.punch_out ? <>{fmtTimeExact(a.punch_out, tz)}{a.corrected_at && <> <span className="tag fixed" title={`Changed by an approved correction, ${fmtStamp(a.corrected_at, tz)}`}>Corrected</span></>}</> : missed ? <span className="tag">No punch-out</span> : <span className="tag solid">Working</span>}</td>
        <td className="num">{a && !missed ? dur(workedMs(a, now)) : '—'}</td>
        <td className="report-tasks">
          {mine.length ? (
            <ol>
              {mine.map((t: Task) => (
                <li key={t.id}>
                  <span className="rt-title">{t.title}</span>
                  {t.rating != null ? <Stars value={t.rating} size={12} /> : <span className="muted sm">Not rated</span>}
                  <span className="no-print"><CeoReact task={t} /></span>
                  {t.ceo_reaction && <span className="print-only">{t.ceo_reaction === 1 ? 'CEO 👍' : 'CEO 👎'}</span>}
                  {t.feedback && <span className="rt-note"><Icon name="note" size={12} /> {t.feedback}{t.rated_by_name ? ` — ${t.rated_by_name}` : ''}</span>}
                </li>
              ))}
            </ol>
          ) : <span className="muted sm">No tasks logged</span>}
        </td>
        <td className="num"><b>{rating(avgRating(mine))}</b></td>
      </tr>
    );
  };

  const table = (rows: React.ReactNode[]) => (
    <div className="table-wrap">
      <table className="table report">
        <thead><tr><th>Person</th><th>Punch in</th><th>Punch out</th><th>Hours</th><th>Tasks · stars · comments</th><th>Day ★</th></tr></thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );

  const shown: Division[] = div ? [div] : DIVISIONS;
  return (
    <>
      <PageHead title="Daily report" date={date} today={today} basePath="/report" keep={{ div }}
        right={<span className="head-chips no-print">
          <Segmented active={div === 'tech' ? 'Tech' : div === 'bd' ? 'BD' : 'All'} items={[
            { label: 'All', href: withQuery('/report', { date: dateQ }) },
            { label: 'Tech', href: withQuery('/report', { date: dateQ, div: 'tech' }) },
            { label: 'BD', href: withQuery('/report', { date: dateQ, div: 'bd' }) },
          ]} />
          <a className="pill dark" href={withQuery('/api/export', { from: date, to: date, div })} download>
            <span className="circle xs light"><Icon name="download" size={14} /></span>CSV
          </a>
          <PrintButton />
        </span>} />
      <p className="print-only report-title">Synq daily report · {fmtDateLong(date)}{div ? ` · ${divisionName(div)}` : ''}</p>

      <section className="card span-all">
        <div className="stat-row">
          <Stat label="People" value={ov.totals.people} />
          <Stat label="Present" value={ov.totals.present} sub={ov.holiday ? `Holiday · ${ov.holiday.name}` : [ov.wfhDay && `WFH day · ${ov.wfhDay.name}`, `${ov.totals.absent} absent`, ov.totals.onLeave && `${ov.totals.onLeave} on leave`, ov.totals.wfh && `${ov.totals.wfh} WFH`].filter(Boolean).join(' · ')} />
          <Stat label="Hours worked" value={dur(hours)} />
          <Stat label="Tasks" value={ov.totals.tasks} sub={`${ov.totals.rated} rated`} />
          <Stat label="Average ★" value={rating(ov.totals.avg)} sub={`30 days: ${rating(ov.totals.avg30)}`} />
        </div>
        <p className="muted sm">Times are the exact moments people tapped punch in and punch out ({tz}). Hours for someone still working count up to now. Approved leave and holidays are not counted as absence; “Corrected” marks a punch fixed through an approved request.</p>
      </section>

      {shown.map((d) => {
        const teams = ov.teams.filter((t) => t.division === d);
        const loose = ov.unassigned.filter((p) => p.division === d);
        return (
          <section key={d} className="report-division">
            <div className="division-head">
              <h2 className="h-xl">{divisionName(d)}</h2>
              <DivisionBadge d={d} long />
            </div>
            {!teams.length && !loose.length && <p className="empty">Nobody in this division yet.</p>}
            {teams.map((t) => {
              const all = [...(t.lead ? [t.lead] : []), ...t.members];
              return (
                <section key={t.id} className="card report-team">
                  <div className="card-head">
                    <h2>{t.name}</h2>
                    <span className="muted">{t.lead ? `Lead · ${t.lead.name}` : 'No lead'} · {all.filter((p) => p.attendance).length} of {plural(all.length, 'person')} present</span>
                  </div>
                  {all.length ? table([...(t.lead ? [person(t.lead, true)] : []), ...t.members.map((p) => person(p))]) : <p className="empty sm">No members.</p>}
                </section>
              );
            })}
            {loose.length > 0 && (
              <section className="card report-team">
                <div className="card-head"><h2>Not in a team</h2><span className="muted">{plural(loose.length, 'person')}</span></div>
                {table(loose.map((p) => person(p)))}
              </section>
            )}
          </section>
        );
      })}
    </>
  );
}
