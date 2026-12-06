import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getClock, requireRole } from '@/lib/session';
import { leadTeam, messagesTo, personHistory } from '@/lib/data';
import { isMemberRole, isWorkerRole } from '@/lib/format';
import { Shell } from '@/components/shell';
import { HistoryView, RANGES, pickRange } from '@/components/history';
import { MessageComposer, SentMessages } from '@/components/client';
import { NavLink } from '@/components/nav-link';
import { Icon } from '@/components/views';

export const metadata: Metadata = { title: 'Person' };

export default async function PersonPage({ params, searchParams }: PageProps<'/people/[id]'>) {
  const me = await requireRole('superadmin', 'admin', 'lead', 'employee', 'intern');
  const { id } = await params;
  if (id === me.id && isWorkerRole(me.role)) redirect('/history');
  if (isMemberRole(me.role)) redirect('/today');
  const { today, tz } = await getClock();
  const range = pickRange((await searchParams).days);
  const h = /^[0-9a-f-]{36}$/i.test(id) ? await personHistory(id, today, RANGES[range]) : null;
  if (!h || h.person.role === 'superadmin') notFound();
  if (me.role === 'lead') {
    const mine = await leadTeam(me.id); // a lead may only open their own team members
    if (!mine || !isMemberRole(h.person.role) || h.person.team_id !== mine.id) redirect('/team');
  }
  const active = me.role === 'lead' ? '/team' : me.role === 'admin' ? '/people' : '/admin/people';
  const ceo = me.role === 'admin' || me.role === 'superadmin';
  // The CEO can message any worker; a lead only reaches this page for their own members (checked above).
  const reachable = (ceo || me.role === 'lead') && h.person.active && isWorkerRole(h.person.role);
  // Leads rate their members, the CEO rates the leads, the super admin rates anyone.
  const grades = me.role === 'superadmin' || me.role === 'lead' || (me.role === 'admin' && h.person.role === 'lead');
  const sent = reachable ? await messagesTo(h.person.id, me.role === 'lead' ? me.id : undefined) : [];
  return (
    <Shell me={me} active={active}>
      <HistoryView h={h} today={today} tz={tz} range={range} basePath={`/people/${id}`} title={h.person.name}
        graderId={grades ? me.id : undefined} noDelete={me.role === 'admin'} reactorId={ceo ? me.id : undefined}
        back={{ href: active, label: me.role === 'lead' ? 'My team' : me.role === 'admin' ? 'People & ratings' : 'People' }}>
        {ceo && h.person.role === 'lead' && (
          <NavLink className="claim-hint link" href={`/sprints/${h.person.id}`}>
            <Icon name="target" size={16} />{h.person.name.split(' ')[0]}’s incentive sprint: targets, KPIs and claims<Icon name="arrow" size={15} />
          </NavLink>
        )}
        {reachable && (
          <div className="grid-msg">
            <section className="card">
              <div className="card-head"><h2>Message {h.person.name.split(' ')[0]}</h2><span className="muted">Pops up on their dashboard</span></div>
              <MessageComposer toId={h.person.id} toName={h.person.name} />
            </section>
            <section className="card">
              <div className="card-head"><h2>Sent</h2><span className="muted">{me.role === 'lead' ? 'Yours · ' : ''}Sent → Seen → Done</span></div>
              <SentMessages items={sent} />
            </section>
          </div>
        )}
      </HistoryView>
    </Shell>
  );
}
