import type { Metadata } from 'next';
import Link from 'next/link';
import { getClock, requireRole } from '@/lib/session';
import { currentAttendance, followUps, lastMissed, myModules, openMessages, personHistory, pipeline, profileById, staffProjects, teamById } from '@/lib/data';
import { ProjectWorkspaces } from '@/components/project-workspace';
import { isBd, dur, fmtDateCaps, fmtDateShort, fmtTime, firstName, greeting, leaveLabel, workedMs } from '@/lib/format';
import { InboxCard, PunchButton, TaskBoard } from '@/components/client';
import { FollowUps, MyDeals, PipelineGlance } from '@/components/biz';
import { MyModules } from '@/components/project-ui';
import { Avatar, DayChecklist, Icon, PageHead, RoleChip, RoleGuide, Sparkline, Stars, Stat, rating } from '@/components/views';

export const metadata: Metadata = { title: 'Today' };

export default async function TodayPage() {
  const me = await requireRole('employee', 'intern');
  const { today, tz } = await getClock();
  // one round trip: the team's lead loads right after the team, and a missed punch-out comes from the month's history
  const team$ = me.team_id ? teamById(me.team_id) : Promise.resolve(null);
  const bd = isBd(me);
  const [cur, hist, team, inbox, lead, mods, pipe, due, projects] = await Promise.all([
    currentAttendance(me.id, today), personHistory(me.id, today, 30), team$, openMessages(me.id), team$.then((t) => (t?.lead_id ? profileById(t.lead_id) : null)),
    myModules(me.id), bd ? pipeline(today) : null, bd ? followUps([me.id], today) : [], staffProjects(me),
  ]);
  const missed = lastMissed(hist!.days.flatMap((d) => d.attendance ?? []), today, cur?.id);
  const day = hist!.days.find((d) => d.date === today);
  const tasks = day?.tasks ?? [];
  const off = day?.leave ?? null, hol = day?.holiday ?? null;
  const state = !cur ? 'out' : cur.punch_out ? 'done' : 'in';
  // Phone week strip: a dot on days you punched in; earlier days open that day in your history.
  const week = {
    dots: hist!.days.filter((d) => d.attendance).map((d) => d.date),
    links: Object.fromEntries(hist!.days.filter((d) => d.date < today).map((d) => [d.date, `/history#day-${d.date}`])),
  };

  return (
    <>
      <PageHead title={`${greeting(tz)}, ${firstName(me.name)}`} sub={fmtDateCaps(today)} today={today} week={week} right={<span className="head-chips"><RoleChip role={me.role} division={me.division} />{team && <span className="chip">{team.name}</span>}</span>} />
      {missed && <Link className="banner link" href={`/leave?fix=${missed}#fix`}><Icon name="clock" size={16} />You did not punch out on {fmtDateShort(missed)}. Ask for a correction<Icon name="arrow" size={16} /></Link>}
      {!cur && (off || hol) && <p className="banner note"><Icon name={off === 'wfh' ? 'home' : 'calendar'} size={16} />{hol ? `Holiday today · ${hol}. Enjoy the day off.` : off === 'wfh' ? 'You are working from home today. Punch in as usual when you start.' : `You are on ${leaveLabel(off!).toLowerCase()} today.${off === 'half' ? ' Punch in for the half you work.' : ''}`}</p>}

      <InboxCard items={inbox} />
      {/* Business Development starts the day with their deals */}
      {bd && pipe && <PipelineGlance stats={pipe.stats} link />}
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
          <TaskBoard userId={me.id} date={today} tasks={tasks} mode="self" meId={me.id} canAdd deletable="own-unrated" placeholder="What did you work on today? Describe it in detail: what you did, links, results. Ctrl/⌘ + Enter to post" />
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

      {bd && pipe && <div className="grid-msg"><FollowUps deals={due} today={today} title="Your follow-ups" /><MyDeals deals={pipe.deals.filter((d) => d.owner_id === me.id && d.stage !== 'won' && d.stage !== 'lost')} /></div>}
      {(mods.length > 0 || (!bd && me.division === 'tech')) && <MyModules modules={mods} today={today} />}
      <ProjectWorkspaces projects={projects} />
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
    </>
  );
}
