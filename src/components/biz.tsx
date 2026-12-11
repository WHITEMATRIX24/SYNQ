// Business and delivery at a glance: the pipeline numbers, follow-ups due, and modules running late. Shown on the Pipeline
// page, a BD member's Today, a BD lead's team page and the management dashboards.
import Link from 'next/link';
import type { BizSummary, DealView, Pipeline } from '@/lib/data';
import { OPEN_STAGES, dealStageLabel, firstName, fmtDateShort, inrShort, plural } from '@/lib/format';
import { Avatar, Icon } from './views';

/** Open pipeline, won this month, win rate and follow-ups due. */
export function PipelineGlance({ stats, link = false }: { stats: Pipeline['stats']; link?: boolean }) {
  const open = (
    <>
      <span className="stat-label"><Icon name="target" size={14} />Open pipeline</span>
      <span className="stat-value">{inrShort(stats.openValue)}</span>
      <span className="stat-sub">{plural(stats.openCount, 'open deal')}{link && <Icon name="arrow" size={13} />}</span>
    </>
  );
  return (
    <section className="card glance span-all pipe-glance" aria-label="Pipeline at a glance">
      {link ? <Link className="glance-cell link" href="/pipeline">{open}</Link> : <div className="glance-cell">{open}</div>}
      <div className="glance-cell">
        <span className="stat-label"><Icon name="check" size={14} />Won this month</span>
        <span className="stat-value">{inrShort(stats.wonValue)}</span>
        <span className="stat-sub">{plural(stats.wonCount, 'deal')}</span>
      </div>
      <div className="glance-cell">
        <span className="stat-label"><Icon name="star" size={14} />Win rate</span>
        <span className="stat-value">{stats.winRate == null ? '–' : <>{stats.winRate}<small>%</small></>}</span>
        <span className="stat-sub">Won of closed, 90 days</span>
      </div>
      <div className="glance-cell">
        <span className="stat-label"><Icon name="bell" size={14} />Follow-ups due</span>
        <span className="stat-value">{stats.due}</span>
        <span className="stat-sub">{stats.due ? 'Today or overdue' : 'All caught up'}</span>
      </div>
    </section>
  );
}

/** Deals to follow up in the next two days, overdue first. */
export function FollowUps({ deals, today, title = 'Follow-ups', showOwner = false }: { deals: DealView[]; today: string; title?: string; showOwner?: boolean }) {
  return (
    <section className="card">
      <div className="card-head"><h2>{title}</h2><Link className="chip" href="/pipeline">Pipeline<Icon name="arrow" size={13} /></Link></div>
      {deals.length ? (
        <ul className="proj-list follow-list">
          {deals.map((d) => {
            const late = d.follow_up_on! < today;
            return (
              <li key={d.id}>
                {showOwner && d.owner_name && <Avatar name={d.owner_name} src={d.owner_avatar} size={28} />}
                <span className="proj-name"><b>{d.company}</b><span>{[dealStageLabel(d.stage), d.next_step, showOwner && d.owner_name ? firstName(d.owner_name) : null].filter(Boolean).join(' · ')}</span></span>
                <span className={`deal-due ${late ? 'late' : d.follow_up_on === today ? 'today' : ''}`}><Icon name="calendar" size={12} />{late ? `Overdue · ${fmtDateShort(d.follow_up_on!)}` : d.follow_up_on === today ? 'Today' : fmtDateShort(d.follow_up_on!)}</span>
              </li>
            );
          })}
        </ul>
      ) : <p className="empty sm">No follow-ups due in the next two days.</p>}
    </section>
  );
}

/** Someone's open deals by stage: how many sit at each step and what they are worth. */
export function MyDeals({ deals }: { deals: DealView[] }) {
  const total = deals.reduce((n, d) => n + (d.value ?? 0), 0);
  return (
    <section className="card">
      <div className="card-head"><h2>Your deals</h2><span className="muted">{deals.length ? `${plural(deals.length, 'open deal')} · ${inrShort(total)}` : 'None open'}</span></div>
      {deals.length ? (
        <ul className="stage-bars">
          {OPEN_STAGES.map((s) => {
            const at = deals.filter((d) => d.stage === s);
            return (
              <li key={s}>
                <span>{dealStageLabel(s)}</span>
                <span className="stage-bar" aria-hidden="true"><i style={{ width: `${(at.length / deals.length) * 100}%` }} /></span>
                <b>{at.length}</b><em>{at.some((d) => d.value) ? inrShort(at.reduce((n, d) => n + (d.value ?? 0), 0)) : ''}</em>
              </li>
            );
          })}
        </ul>
      ) : <p className="empty sm">Add your first deal on the Pipeline tab: every call and follow-up lives there.</p>}
    </section>
  );
}

/** Management's row: the pipeline and delivery across client projects. Each half hides until its migration has run. */
export function BizRow({ biz, today }: { biz: BizSummary; today: string }) {
  const { bd, delivery } = biz;
  if (!bd && !delivery) return null;
  return (
    <div className="grid-msg span-all biz-row">
      {bd && (
        <Link className="card div-card biz-card" href="/pipeline">
          <div className="card-head"><h2><Icon name="target" size={18} /> Business development</h2><span className="circle sm"><Icon name="arrow" size={15} /></span></div>
          <span className="big-num">{inrShort(bd.openValue)}</span>
          <span className="muted">open across {plural(bd.openCount, 'deal')}</span>
          <div className="hero-foot">
            <span><b>{inrShort(bd.wonValue)}</b><span>won this month</span></span>
            <span><b>{bd.wonCount}</b><span>{bd.wonCount === 1 ? 'deal won' : 'deals won'}</span></span>
            <span className={bd.overdue ? 'warn' : undefined}><b>{bd.overdue}</b><span>overdue follow-ups</span></span>
          </div>
        </Link>
      )}
      {delivery && (
        <section className="card biz-card">
          <div className="card-head"><h2><Icon name="code" size={18} /> Delivery</h2><span className="muted">{plural(delivery.open, 'open module')}</span></div>
          <div className="hero-foot top">
            <span className={delivery.overdue.length ? 'warn' : undefined}><b>{delivery.overdue.length}</b><span>past due</span></span>
            <span><b>{delivery.testing}</b><span>waiting for client sign-off</span></span>
          </div>
          {delivery.overdue.length ? (
            <ul className="proj-list">
              {delivery.overdue.slice(0, 4).map((m) => (
                <li key={m.id}>
                  <Link className="proj-name proj-link" href={`/projects/${m.project.id}`}><b>{m.name}</b><span>{m.project.name}</span></Link>
                  <span className="deal-due late"><Icon name="calendar" size={12} />{fmtDateShort(m.due_on)}</span>
                </li>
              ))}
            </ul>
          ) : <p className="empty sm">{delivery.open ? 'Every module is on time.' : 'No modules tracked yet. Leads add them on each project page.'}</p>}
          {delivery.overdue.length > 4 && <p className="muted sm">and {delivery.overdue.length - 4} more</p>}
        </section>
      )}
    </div>
  );
}
