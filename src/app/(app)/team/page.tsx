import type { Metadata } from 'next';
import Link from 'next/link';
import { getClock, requireRole } from '@/lib/session';
import { dayBlocks, followUps, myModules, pipeline, approvedLeave, attendanceFor, currentAttendance, holidaysIn, leadProjectProgress, leadTeam, missedPunchOut, openMessages, pendingFor, staffProjects, tasksFor, teamMembers, wfhDaysIn } from '@/lib/data';
import { isBd, isTechLead, addDays, attLine, avgRating, fmtDateShort, isDate, leaveLabel, leaveOn, plural, workedMs } from '@/lib/format';
import { InboxCard, MessageComposer, RateQueue, TaskBoard } from '@/components/client';
import { FollowUps, PipelineGlance } from '@/components/biz';
import { MyModules } from '@/components/project-ui';
import { ProjectWorkspaces } from '@/components/project-workspace';
import { TeamProjectProgress } from '@/components/team-progress';
import { WorkDataRefresh } from '@/components/client-portal-ui';
import { TodayPlan } from '@/components/planner-ui';
import { Avatar, DayChecklist, DivisionBadge, Icon, PageHead, RoleChip, RoleGuide, Stars, Timeline, dayLabel, rating } from '@/components/views';

export const metadata: Metadata = { title: 'My team' };

export default async function TeamPage({ searchParams }: PageProps<'/team'>) {
  const me = await requireRole('lead');
  const projects = await staffProjects(me);
  const { today, tz } = await getClock();
  const q = (await searchParams).date;
  const date = isDate(q) && q <= today ? q : today;
  // three round trips instead of four: the lead's own punch and inbox load with the team, everything else after the members
  const [team, cur, inbox] = await Promise.all([leadTeam(me.id), currentAttendance(me.id, today), openMessages(me.id)]);
  const members = team ? await teamMembers(team.id) : [];
  const ids = [me.id, ...members.map((m) => m.id)];
  const memberIds = members.map((m) => m.id);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  // Two weeks of the team's tasks feed the rating queue; the last 7 days feed the weekly summary.
  const bd = isBd(me);
  const [mods, pipe, due, plan, progress] = await Promise.all([myModules(me.id), bd ? pipeline(today) : null, bd ? followUps(ids, today) : [], isTechLead(me) ? dayBlocks(me.id, today) : null, leadProjectProgress(me, today)]);
  const [tasks, att, missed, recent, att7, leave, company, pending] = await Promise.all([
    tasksFor(ids, date, date), attendanceFor(ids, date, date), missedPunchOut(me.id, today, cur?.id),
    memberIds.length ? tasksFor(memberIds, addDays(today, -13), today) : [], memberIds.length ? attendanceFor(memberIds, week[0], today) : [],
    approvedLeave(ids, date < week[0] ? date : week[0], today), holidaysIn(date < week[0] ? date : week[0], today), pendingFor(me),
  ]);
  const holiday = company.find((h) => h.day === date && h.kind === 'holiday'), wfhDay = company.find((h) => h.day === date && h.kind === 'wfh');
  const wfh = wfhDaysIn(company);
  const offOn = (id: string, d: string) => leaveOn(leave, id, d, wfh);
  const nameOf = new Map(members.map((m) => [m.id, m.name]));
  const queue = recent.filter((t) => t.rating == null).sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id)
    .map((task) => ({ task, who: nameOf.get(task.user_id) ?? '', when: dayLabel(task.date, today) }));
  const weekRows = members.map((m) => {
    const days = att7.filter((a) => a.user_id === m.id);
    const done = recent.filter((t) => t.user_id === m.id && t.date >= week[0]);
    return {
      m, present: new Set(days.map((a) => a.date)),
      hours: days.reduce((s, a) => s + workedMs(a), 0) / 36e5,
      tasks: done.length, avg: avgRating(done), open: done.filter((t) => t.rating == null).length,
    };
  });
  const attOf = (id: string) => att.find((a) => a.user_id === id) ?? null;
  const line = (id: string) => { const a = attOf(id), off = offOn(id, date); return !a && off ? leaveLabel(off) : !a && holiday ? `Holiday · ${holiday.name}` : attLine(a, tz); };
  const tasksOf = (id: string) => tasks.filter((t) => t.user_id === id);
  const unrated = tasks.filter((t) => t.user_id !== me.id && t.rating == null).length;

  return (
    <>
      <WorkDataRefresh />
      <PageHead title={team?.name ?? 'My team'} date={date} today={today} basePath="/team"
        right={<span className="head-chips"><RoleChip role={me.role} division={me.division} />{team && <><DivisionBadge d={team.division} long /><span className="chip solid">{plural(members.length, 'member')}</span>{pending > 0 && <a className="chip accent" href="/leave#approvals">{plural(pending, 'request')} to approve</a>}{queue.length > 0 && <a className="chip" href="#to-rate">{plural(queue.length, 'task')} to rate</a>}<a className="chip" href={`/api/export?from=${addDays(today, -29)}`} download><Icon name="download" size={14} />Team CSV</a></>}</span>} />
      {missed && <Link className="banner link" href={`/leave?fix=${missed}#fix`}><Icon name="clock" size={16} />You did not punch out on {fmtDateShort(missed)}. Ask for a correction<Icon name="arrow" size={16} /></Link>}

      <InboxCard items={inbox} />
      {plan && <TodayPlan blocks={plan} tz={tz} />}
      {/* a BD lead watches the team's deals; anyone in charge of modules updates them here */}
      {bd && pipe && <><PipelineGlance stats={pipe.stats} link /><FollowUps deals={due} today={today} title="Team follow-ups" showOwner /></>}
      {mods.length > 0 && <MyModules modules={mods} today={today} />}
      <ProjectWorkspaces projects={projects} />
      <TeamProjectProgress progress={progress} today={today} tz={tz} />
      {!team ? (
        <section className="card empty-card">
          <h2>No team assigned yet</h2>
          <p className="muted">The super admin assigns team members to you. You can still punch in and log your own work below.</p>
        </section>
      ) : (
        <section className="card glass span-all">
          <div className="card-head"><h2>Who&apos;s in</h2><span className="muted">{date === today ? 'Live' : 'That day'}</span></div>
          <Timeline rows={[{ id: me.id, name: me.name, attendance: attOf(me.id), avatar: me.avatar_url, leave: offOn(me.id, date) },
            ...members.map((m) => ({ id: m.id, name: m.name, attendance: attOf(m.id), href: `/people/${m.id}`, avatar: m.avatar_url, leave: offOn(m.id, date) }))]}
            tz={tz} isToday={date === today} holiday={holiday?.name} wfhDay={wfhDay?.name} />
        </section>
      )}

      {team && members.length > 0 && (
        <div className="grid-lead">
          <section className="card" id="to-rate">
            <div className="card-head"><h2>To rate</h2><span className="muted">{queue.length ? `${plural(queue.length, 'task')} · last 14 days` : 'All caught up'}</span></div>
            <RateQueue items={queue} />
          </section>
          <section className="card">
            <div className="card-head"><h2>Message your team</h2><span className="muted">{plural(members.length, 'person')} {members.length === 1 ? 'gets' : 'get'} it</span></div>
            <MessageComposer toId={null} toName="Team" />
          </section>
          <section className="card span-all">
            <div className="card-head"><h2>This week</h2><span className="muted">Last 7 days</span></div>
            <div className="table-wrap">
              <table className="table week-table">
                <thead><tr><th>Member</th><th>Attendance</th><th className="num">Hours</th><th className="num">Tasks</th><th>Rating</th><th className="num">To rate</th></tr></thead>
                <tbody>
                  {weekRows.map(({ m, present, hours, tasks: n, avg, open }) => (
                    <tr key={m.id}>
                      <td><Link className="person-cell" href={`/people/${m.id}`}><Avatar name={m.name} size={32} src={m.avatar_url} /><span><b>{m.name}</b><span className="muted">{m.role === 'intern' ? 'Intern' : 'Employee'}</span></span></Link></td>
                      <td><span className="week-dots" aria-label={`${present.size} of 7 days present`}>{week.map((d) => { const off = offOn(m.id, d); return <i key={d} className={present.has(d) ? 'on' : off ? (off === 'wfh' ? 'wfh' : 'off') : ''} title={`${dayLabel(d, today)}${off ? ` · ${leaveLabel(off)}` : ''}`} />; })}</span></td>
                      <td className="num">{hours ? `${hours.toFixed(1)}h` : '–'}</td>
                      <td className="num">{n}</td>
                      <td><span className="rating-cell"><b>{rating(avg)}</b><Stars value={avg} size={11} /></span></td>
                      <td className="num">{open ? <a className="chip solid" href="#to-rate">{open}</a> : <span className="muted">0</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <div className="grid-cards">
        {members.map((m) => {
          const mine = tasksOf(m.id);
          return (
            <section key={m.id} className="card member">
              <header className="member-head">
                <Avatar name={m.name} size={44} src={m.avatar_url} />
                <span className="member-id">
                  <Link href={`/people/${m.id}`}><b>{m.name}</b></Link>
                  <span className="muted">{line(m.id)}</span>
                </span>
                <span className="member-score"><b>{rating(avgRating(mine))}</b><Stars value={avgRating(mine)} size={11} /></span>
              </header>
              <TaskBoard userId={m.id} date={date} tasks={mine} mode="lead" meId={me.id} canAdd deletable="all"
                placeholder={`What did ${m.name.split(' ')[0]} work on? Describe it in detail. Ctrl/⌘ + Enter to post`} />
            </section>
          );
        })}
        <section className="card member mine">
          <header className="member-head">
            <Avatar name={me.name} size={44} src={me.avatar_url} />
            <span className="member-id"><b>Your own work</b><span className="muted">{line(me.id)}</span></span>
          </header>
          <TaskBoard userId={me.id} date={date} tasks={tasksOf(me.id)} mode="self" meId={me.id} canAdd deletable="own-unrated" />
        </section>
      </div>

      {date === today && (
        <DayChecklist items={[
          { label: 'Punch in', done: !!cur, hint: cur ? 'You are on the timeline' : 'Tap Punch in at the top' },
          { label: 'Rate your team', done: tasks.some((t) => t.user_id !== me.id) && unrated === 0, hint: unrated ? `${plural(unrated, 'task')} waiting for stars` : 'Stars appear on each member card' },
          { label: 'Log your own work', done: tasksOf(me.id).length > 0, hint: 'Bottom card · the CEO rates these' },
          { label: 'Punch out', done: !!cur?.punch_out, hint: 'Tap it again when you leave' },
        ]} />
      )}
      <RoleGuide role={me.role} division={me.division} />
    </>
  );
}
