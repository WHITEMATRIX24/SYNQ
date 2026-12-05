import type { Metadata } from 'next';
import { getClock, requireRole } from '@/lib/session';
import { currentAttendance, missedPunchOut, openMessages, personHistory, profileById, teamById } from '@/lib/data';
import { dur, fmtDateCaps, fmtTime, firstName, greeting, workedMs } from '@/lib/format';
import { Shell } from '@/components/shell';
import { InboxCard, PunchButton, TaskBoard } from '@/components/client';
import { Avatar, DayChecklist, Icon, PageHead, RoleChip, RoleGuide, Sparkline, Stars, Stat, rating } from '@/components/views';

export const metadata: Metadata = { title: 'Today' };

export default async function TodayPage() {
  const me = await requireRole('employee', 'intern');
  const { today, tz } = await getClock();
  const [cur, hist, team] = await Promise.all([
    currentAttendance(me.id, today), personHistory(me.id, today, 30), me.team_id ? teamById(me.team_id) : null,
  ]);
  const [missed, lead, inbox] = await Promise.all([missedPunchOut(me.id, today, cur?.id), team?.lead_id ? profileById(team.lead_id) : null, openMessages(me.id)]);
  const tasks = hist!.days.find((d) => d.date === today)?.tasks ?? [];
  const state = !cur ? 'out' : cur.punch_out ? 'done' : 'in';
  // Phone week strip: a dot on days you punched in; earlier days open that day in your history.
  const week = {
    dots: hist!.days.filter((d) => d.attendance).map((d) => d.date),
    links: Object.fromEntries(hist!.days.filter((d) => d.date < today).map((d) => [d.date, `/history#day-${d.date}`])),
  };

  return (
    <Shell me={me} active="/today">
      <PageHead title={`${greeting(tz)}, ${firstName(me.name)}`} sub={fmtDateCaps(today)} today={today} week={week} right={<span className="head-chips"><RoleChip role={me.role} division={me.division} />{team && <span className="chip">{team.name}</span>}</span>} />
      {missed && <p className="banner"><Icon name="clock" size={16} />You did not punch out on {missed}. Let your team lead know.</p>}

      <InboxCard items={inbox} />
      <div className="grid-today">
        <section className="card ink punch-card">
          <div className="card-head"><h2>Attendance</h2><span className="muted">{state === 'out' ? 'Not started' : state === 'in' ? 'Working' : 'Finished'}</span></div>
          <div className="punch-big" suppressHydrationWarning>{cur ? dur(workedMs(cur)) : '0h 00m'}</div>
          <div className="punch-times">
            <span><span className="muted">In</span><b>{fmtTime(cur?.punch_in, tz)}</b></span>
            <span><span className="muted">Out</span><b>{fmtTime(cur?.punch_out, tz)}</b></span>
          </div>
          <PunchButton state={state} since={cur?.punch_in} tz={tz} big />
          <p className="muted sm">Times are recorded the moment you tap and can&apos;t be edited.</p>
        </section>

        <section className="card">
          <div className="card-head"><h2>Today&apos;s tasks</h2><span className="muted">{tasks.length} logged</span></div>
          <TaskBoard userId={me.id} date={today} tasks={tasks} mode="self" meId={me.id} canAdd deletable="own-unrated" placeholder="What did you finish? Press Enter" />
        </section>

        <section className="card">
          <div className="card-head"><h2>My rating</h2><span className="muted">Last 30 days</span></div>
          <div className="big-num">{rating(hist!.stats.avg)}<span className="big-unit">/ 5</span></div>
          <Stars value={hist!.stats.avg} size={16} />
          <Sparkline values={hist!.trend.map((d) => d.value)} />
          <div className="mini-person">
            {team ? <><Avatar name={lead?.name ?? team.name} size={32} src={lead?.avatar_url} /><span><b>{team.name}</b><span className="muted">{lead ? `Lead · ${lead.name}` : 'No lead yet'}</span></span></>
              : <span className="muted">You are not in a team yet.</span>}
          </div>
        </section>
      </div>

      <div className="grid-duo">
        <DayChecklist items={[
          { label: 'Punch in', done: !!cur, hint: cur ? `at ${fmtTime(cur.punch_in, tz)}` : 'Tap the button when you start' },
          { label: 'Log your work', done: tasks.length > 0, hint: tasks.length ? `${tasks.length} task${tasks.length > 1 ? 's' : ''} logged` : 'Add each task as you finish it' },
          { label: 'Get rated', done: tasks.length > 0 && tasks.every((t) => t.rating != null), hint: lead ? `${lead.name.split(' ')[0]} rates your tasks` : 'Your lead rates your tasks' },
          { label: 'Punch out', done: !!cur?.punch_out, hint: cur?.punch_out ? `at ${fmtTime(cur.punch_out, tz)}` : 'Tap it again when you leave' },
        ]} />
        <section className="card role-card">
          <div className="role-top">
            <Avatar name={me.name} size={56} src={me.avatar_url} />
            <span><b>{me.name}</b><RoleChip role={me.role} division={me.division} /></span>
          </div>
          <div className="stat-row">
            <Stat label="Days present" value={hist!.stats.daysPresent} sub="last 30 days" />
            <Stat label="Hours" value={Math.round(hist!.stats.hours)} sub="last 30 days" />
            <Stat label="Tasks" value={hist!.stats.tasks} sub={`${hist!.stats.rated} rated`} />
          </div>
        </section>
      </div>
      <RoleGuide role={me.role} division={me.division} />
    </Shell>
  );
}
