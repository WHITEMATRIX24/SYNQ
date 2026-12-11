// Company dashboard shared by the CEO (/dashboard) and the super admin (/admin): the day at a glance, what needs a hand,
// then who is in, the divisions and the teams.
import Link from 'next/link';
import type { Overview } from '@/lib/data';
import { divisionName, isLive, divisionShort, fmtDateShort, firstName, plural } from '@/lib/format';
import type { Profile } from '@/lib/types';
import { Avatar, AvatarStack, Bars, DivisionBadge, Icon, PageHead, Progress, RoleChip, RoleGuide, Segmented, Sparkline, Stars, Timeline, rating, withQuery } from './views';

export function OverviewView({ ov, today, tz, basePath, title, viewer, pending = 0, children }: { ov: Overview; today: string; tz: string; basePath: string; title: string; viewer: Profile; pending?: number; children?: React.ReactNode }) {
  const isToday = ov.date === today;
  const t = ov.totals;
  const person = (id: string) => `/people/${id}`;
  const top = [...ov.everyone].filter((p) => p.avg30 != null).sort((a, b) => b.avg30! - a.avg30!)[0];
  const topTeam = top && ov.teams.find((x) => x.lead?.id === top.id || x.members.some((m) => m.id === top.id));
  // approved leave, a half day or WFH is not absence, and nobody is absent on a holiday
  const absent = ov.holiday ? [] : ov.everyone.filter((p) => !p.attendance && !p.leave);
  const away = ov.everyone.filter((p) => !p.attendance && p.leave);
  const noPunchOut = ov.everyone.filter((p) => p.attendance && !p.attendance.punch_out && !isLive(p.attendance));
  const unratedToday = ov.everyone.filter((p) => (p.role === 'employee' || p.role === 'intern') && p.tasks > p.rated);
  const attention = [
    pending && { icon: 'calendar', text: `${plural(pending, 'request')} waiting for approval`, sub: 'Leave and punch fixes', href: '/leave#approvals' },
    absent.length && { icon: 'user', text: `${plural(absent.length, 'person')} not punched in`, sub: absent.slice(0, 3).map((p) => firstName(p.name)).join(', ') + (absent.length > 3 ? '…' : '') },
    noPunchOut.length && { icon: 'clock', text: `${plural(noPunchOut.length, 'missed punch-out')}`, sub: noPunchOut.map((p) => firstName(p.name)).join(', ') },
    unratedToday.length && { icon: 'star', text: `${plural(unratedToday.reduce((s, p) => s + p.tasks - p.rated, 0), 'task')} waiting for a rating`, sub: isToday ? 'Today' : fmtDateShort(ov.date) },
    ov.unratedOld && { icon: 'history', text: `${plural(ov.unratedOld, 'older task')} never rated`, sub: 'Last 30 days' },
    ov.unassigned.length && { icon: 'team', text: `${plural(ov.unassigned.length, 'person')} without a team`, sub: ov.unassigned.slice(0, 3).map((p) => firstName(p.name)).join(', '),
      href: viewer.role === 'superadmin' ? '/admin/teams' : undefined },
  ].filter(Boolean) as { icon: string; text: string; sub: string; href?: string }[];

  const rows = [
    ...ov.teams.flatMap((team) => [...(team.lead ? [team.lead] : []), ...team.members]),
    ...ov.unassigned,
  ].map((p) => ({ id: p.id, name: p.name, attendance: p.attendance, href: person(p.id), avatar: p.avatar_url, leave: p.leave }));

  const div = ov.division;
  const dateQ = isToday ? null : ov.date;
  const scopeName = div ? divisionName(div) : 'Company';

  return (
    <>
      <PageHead title={title} date={ov.date} today={today} basePath={basePath} keep={{ div }}
        right={<span className="head-chips">
          <RoleChip role={viewer.role} division={viewer.division} />
          <Segmented active={div ? divisionShort(div) : 'All'} items={[
            { label: 'All', href: withQuery(basePath, { date: dateQ }) },
            { label: 'Tech', href: withQuery(basePath, { date: dateQ, div: 'tech' }) },
            { label: 'BD', href: withQuery(basePath, { date: dateQ, div: 'bd' }) },
          ]} />
        </span>} />

      {/* who is in, first: the one thing everyone opens the dashboard for */}
      <section className="card glass span-all tl-compact">
        <div className="card-head">
          <h2>Attendance · {scopeName}</h2>
          <span className="muted">{isToday ? 'Live, from punch-in to punch-out' : fmtDateShort(ov.date)}</span>
        </div>
        <Timeline rows={rows} tz={tz} isToday={isToday} holiday={ov.holiday?.name} wfhDay={ov.wfhDay?.name} />
      </section>

      <section className="card glance span-all" aria-label={`${scopeName} at a glance`}>
        <div className="glance-cell">
          <span className="stat-label"><Icon name="user" size={14} />Present</span>
          <span className="stat-value">{t.present}<small>/{t.people}</small></span>
          <Progress value={t.people ? t.present / t.people : 0} label={`${scopeName} present`} />
        </div>
        <div className="glance-cell">
          <span className="stat-label"><Icon name="clock" size={14} />{isToday ? 'Working now' : 'Absent'}</span>
          <span className="stat-value">{isToday ? t.working : t.absent}</span>
          <span className="stat-sub">{isToday ? (t.working ? <><i className="live-dot" aria-hidden="true" />Punched in, not out yet</> : 'Nobody on the clock') : ov.holiday ? `Holiday · ${ov.holiday.name}` : 'No punch, no leave'}</span>
        </div>
        <Link className="glance-cell link" href={withQuery('/calendar', { m: ov.date.slice(0, 7) === today.slice(0, 7) ? null : ov.date.slice(0, 7) })}>
          <span className="stat-label"><Icon name="calendar" size={14} />Away</span>
          <span className="stat-value">{t.onLeave + t.wfh}</span>
          <span className="stat-sub">{t.onLeave} on leave · {t.wfh} WFH<Icon name="arrow" size={13} /></span>
        </Link>
        <div className="glance-cell">
          <span className="stat-label"><Icon name="note" size={14} />Tasks {isToday ? 'today' : 'that day'}</span>
          <span className="stat-value">{t.tasks}</span>
          <span className="stat-sub">{t.tasks ? `${t.rated} rated${t.avg != null ? ` · ${rating(t.avg)} ★` : ''}` : 'None logged yet'}</span>
        </div>
        <div className="glance-cell spark-cell">
          <span className="stat-label"><Icon name="activity" size={14} />Presence · 14 days</span>
          <Sparkline values={ov.presence.map((d) => d.value)} max={Math.max(1, t.people)} w={200} h={44} fill={false} />
        </div>
      </section>

      <div className="grid3 attn-first span-all">
        <section className="card">
          <div className="card-head"><h2>Needs attention</h2><span className="muted">{attention.length || 'All clear'}</span></div>
          {attention.length ? (
            <ul className="pill-list">
              {attention.map((a) => (
                <li key={a.text}><span className="circle xs dark"><Icon name={a.icon} size={14} /></span><span><b>{a.href ? <Link href={a.href} className="stretch">{a.text}</Link> : a.text}</b><span>{a.sub}</span></span></li>
              ))}
            </ul>
          ) : <p className="empty">{away.length ? `Everyone else is in and every task is rated.` : 'Everyone is in and every task is rated.'}</p>}
        </section>

        <section className="card">
          <div className="card-head"><h2>Ratings</h2><span className="muted">Last 30 days</span></div>
          <div className="big-num">{rating(t.avg30)}<span className="big-unit">/ 5</span></div>
          <Stars value={t.avg30} size={16} />
          <Sparkline values={ov.trend.map((d) => d.value)} />
          <ul className="legend">
            {ov.teams.map((team) => (
              <li key={team.id}><span className="legend-dot" /><span>{team.name}</span><b>{rating(team.avg30)}</b></li>
            ))}
            {!ov.teams.length && <li className="muted">No teams yet</li>}
          </ul>
        </section>

        <section className="card ink orb-card">
          <div className="card-head"><h2>Top performer</h2><span className="muted">30-day average</span></div>
          <div className="orb" aria-hidden="true"><i /><i /><i /></div>
          {top ? (
            <Link href={person(top.id)} className="orb-foot">
              <Avatar name={top.name} size={40} src={top.avatar_url} />
              <span><b>{top.name}</b><span>{topTeam?.name ?? 'No team'} · {rating(top.avg30)} ★</span></span>
              <span className="circle sm light"><Icon name="arrow" size={16} /></span>
            </Link>
          ) : <p className="orb-foot muted">Ratings will appear once leads start rating tasks.</p>}
        </section>

      </div>
      {children}

      {!div && (
        <div className="grid-div">
          {ov.divisions.map((d) => (
            <Link key={d.division} href={withQuery(basePath, { date: dateQ, div: d.division })} className="card div-card">
              <div className="card-head">
                <h2><Icon name={d.division === 'tech' ? 'code' : 'briefcase'} size={18} /> {divisionName(d.division)}</h2>
                <span className="circle sm"><Icon name="arrow" size={15} /></span>
              </div>
              <div className="div-stats">
                <span><b>{d.present}<small>/{d.people}</small></b><span className="muted">present</span></span>
                <span><b>{d.tasks}</b><span className="muted">tasks {isToday ? 'today' : 'that day'}</span></span>
                <span><b>{rating(d.avg30)}</b><span className="muted">30-day ★</span></span>
                <span><b>{d.teams}</b><span className="muted">{d.teams === 1 ? 'team' : 'teams'}</span></span>
              </div>
              <Progress value={d.people ? d.present / d.people : 0} label={`${divisionName(d.division)} present`} />
            </Link>
          ))}
        </div>
      )}

      <div className="team-head">
        <h2 className="h-xl">Teams <sup>{ov.teams.length}</sup></h2>
        <span className="muted">{plural(t.people, 'person')} · {t.tasks} {t.tasks === 1 ? 'task' : 'tasks'} logged {isToday ? 'today' : 'that day'}</span>
      </div>

      <div className="grid-teams">
        <section className="card ink teams-panel">
          {ov.teams.length ? ov.teams.map((team) => {
            const all = [...(team.lead ? [team.lead] : []), ...team.members];
            const present = all.filter((p) => p.attendance).length;
            const tasks = all.reduce((s, p) => s + p.tasks, 0);
            return (
              <div key={team.id} className="team-col">
                <h3>{team.name} <DivisionBadge d={team.division} /></h3>
                <span className="team-lead">{team.lead ? <>Lead · {team.lead.name}</> : 'No lead yet'}</span>
                <AvatarStack names={all.map((p) => p.name)} />
                <span className="team-label">PRESENT</span>
                <Progress value={all.length ? present / all.length : 0} label={`${team.name} present`} />
                <span className="team-icons">
                  <span title="Members"><Icon name="users" size={15} />{all.length}</span>
                  <span title="Tasks logged"><Icon name="note" size={15} />{tasks}</span>
                  <span title="30-day rating"><Icon name="star" size={15} />{rating(team.avg30)}</span>
                </span>
              </div>
            );
          }) : <p className="muted">No {div ? divisionShort(div) + ' ' : ''}teams yet. The super admin creates them under Teams.</p>}
        </section>
        <section className="card">
          <div className="card-head"><h2>Star ratings</h2><span className="muted">Tasks, last 30 days</span></div>
          <Bars data={ov.distribution} labels={['1★', '2★', '3★', '4★', '5★']} highlight={ov.distribution.indexOf(Math.max(...ov.distribution))} />
        </section>
      </div>
      <RoleGuide role={viewer.role} division={viewer.division} />
    </>
  );
}
