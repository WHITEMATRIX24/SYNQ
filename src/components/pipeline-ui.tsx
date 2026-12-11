'use client';
// The BD pipeline board: deals in stage columns, Mine or everyone, and one modal to add, work and log a deal.
import Link from 'next/link';
import { useState } from 'react';
import { createDeal, dealToProject, deleteDeal, logTouch, updateDeal } from '@/app/actions';
import type { DealView, Pipeline } from '@/lib/data';
import { DEAL_STAGES, OPEN_STAGES, TOUCH_KINDS, dealStageLabel, firstName, fmtDateShort, fmtStamp, inr, inrShort, touchLabel } from '@/lib/format';
import type { DealStage, TouchKind } from '@/lib/types';
import { Modal, Spinner, useModalClose } from './client';
import { DateField, Select, type Choice } from './pickers';
import { useRun } from './sprint-ui';
import { Avatar, Icon } from './views';

type Viewer = { id: string; all: boolean; boss: boolean };
const TOUCH_ICON: Record<TouchKind, string> = { call: 'bell', email: 'send', meeting: 'users', note: 'note' };

/** "Overdue · Dec 9", "Today", "Dec 18". */
function FollowUp({ on, today }: { on: string; today: string }) {
  const tone = on < today ? 'late' : on === today ? 'today' : '';
  const text = on < today ? `Overdue · ${fmtDateShort(on)}` : on === today ? 'Today' : fmtDateShort(on);
  return <span className={`deal-due ${tone}`}><Icon name="calendar" size={12} />{text}</span>;
}

function DealCard({ d, today, onOpen }: { d: DealView; today: string; onOpen: () => void }) {
  return (
    <button type="button" className={`deal-card ${d.stage}`} onClick={onOpen}>
      <span className="deal-top"><b>{d.company}</b>{d.value != null && <span className="deal-value">{inrShort(d.value)}</span>}</span>
      {d.next_step && <span className="deal-next">{d.next_step}</span>}
      <span className="deal-foot">
        {d.owner_name ? <span className="deal-owner"><Avatar name={d.owner_name} src={d.owner_avatar} size={20} />{firstName(d.owner_name)}</span> : <span className="deal-owner muted">No owner</span>}
        {d.stage === 'won' ? <span className="deal-due won"><Icon name="check" size={12} />Won {d.closed_on && fmtDateShort(d.closed_on)}</span>
          : d.stage === 'lost' ? <span className="deal-due">Lost {d.closed_on && fmtDateShort(d.closed_on)}</span>
          : d.follow_up_on && <FollowUp on={d.follow_up_on} today={today} />}
      </span>
    </button>
  );
}

/** The board. Columns for the open stages, then the deals closed in the last 90 days. */
export function PipelineBoard({ data, today, tz, viewer }: { data: Pipeline; today: string; tz: string; viewer: Viewer }) {
  const [mine, setMine] = useState(!viewer.all);
  const [open, setOpen] = useState<number | null>(null);
  const deals = mine ? data.deals.filter((d) => d.owner_id === viewer.id) : data.deals;
  const columns: { key: string; label: string; list: DealView[] }[] = [
    ...OPEN_STAGES.map((s) => ({ key: s, label: dealStageLabel(s), list: deals.filter((d) => d.stage === s) })),
    { key: 'closed', label: 'Closed · 90 days', list: deals.filter((d) => d.stage === 'won' || d.stage === 'lost') },
  ];
  const current = data.deals.find((d) => d.id === open) ?? null;
  return (
    <>
      <div className="board-bar">
        <div className="seg" role="radiogroup" aria-label="Whose deals">
          <button type="button" role="radio" aria-checked={mine} className={mine ? 'on' : ''} onClick={() => setMine(true)}>Mine</button>
          <button type="button" role="radio" aria-checked={!mine} className={!mine ? 'on' : ''} onClick={() => setMine(false)}>Everyone</button>
        </div>
        <span className="muted">{deals.length ? `${deals.length} ${deals.length === 1 ? 'deal' : 'deals'}` : ''}</span>
      </div>
      <div className="board" role="list" aria-label="Pipeline">
        {columns.map((c) => {
          const total = c.list.filter((d) => d.stage !== 'lost').reduce((n, d) => n + (d.value ?? 0), 0);
          return (
            <section key={c.key} className={`board-col ${c.key}`} role="listitem" aria-label={c.label}>
              <header><b>{c.label}</b><span className="count">{c.list.length}</span>{total > 0 && <span className="muted">{inrShort(total)}</span>}</header>
              <div className="board-cards">
                {c.list.length ? c.list.map((d) => <DealCard key={d.id} d={d} today={today} onOpen={() => setOpen(d.id)} />)
                  : <p className="board-empty">{c.key === 'closed' ? 'Nothing closed lately' : 'No deals here'}</p>}
              </div>
            </section>
          );
        })}
      </div>
      {current && <DealModal key={current.id} deal={current} data={data} today={today} tz={tz} viewer={viewer} onClose={() => setOpen(null)} />}
    </>
  );
}

/** "+ New deal" in the page head. */
export function NewDealButton({ data, today, tz, viewer }: { data: Pipeline; today: string; tz: string; viewer: Viewer }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn dark sm" onClick={() => setOpen(true)}><Icon name="plus" size={15} />New deal</button>
      {open && <DealModal deal={null} data={data} today={today} tz={tz} viewer={viewer} onClose={() => setOpen(false)} />}
    </>
  );
}

type Fields = { company: string; contact: string; need: string; value: string; ownerId: string; nextStep: string; followUpOn: string; stage: DealStage; lostReason: string };
const fieldsOf = (d: DealView | null, me: string): Fields => ({
  company: d?.company ?? '', contact: d?.contact ?? '', need: d?.need ?? '', value: d?.value != null ? String(d.value) : '',
  ownerId: d ? d.owner_id ?? '' : me, nextStep: d?.next_step ?? '', followUpOn: d?.follow_up_on ?? '', stage: d?.stage ?? 'lead', lostReason: d?.lost_reason ?? '',
});

/** Add a deal, or work one: its details and stage, the activity log, and (for management) turning a win into a project. */
function DealModal({ deal, data, today, tz, viewer, onClose }: { deal: DealView | null; data: Pipeline; today: string; tz: string; viewer: Viewer; onClose: () => void }) {
  const [closing, close] = useModalClose(onClose);
  const [pending, run] = useRun();
  const [f, setF] = useState(fieldsOf(deal, viewer.id));
  const [kind, setKind] = useState<TouchKind>('call');
  const [touch, setTouch] = useState('');
  const [sure, setSure] = useState(false);
  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setF((o) => ({ ...o, [k]: v }));
  const canEdit = !deal || viewer.all || deal.owner_id === viewer.id || deal.created_by === viewer.id;
  const people: Choice[] = [{ value: '', label: 'No owner', icon: 'user' }, ...data.people.map((p) => ({ value: p.id, label: p.name, hint: p.role === 'lead' ? 'lead' : undefined, avatar: { name: p.name, src: p.avatar_url } }))];
  const payload = { company: f.company, contact: f.contact, need: f.need, value: f.value || null, nextStep: f.nextStep, followUpOn: f.followUpOn || null, stage: f.stage,
    lostReason: f.lostReason, ...(viewer.all ? { ownerId: f.ownerId || null } : {}) };
  return (
    <Modal title={deal ? deal.company : 'New deal'} onClose={close} closing={closing} className="deal-modal">
      {deal && (
        <div className="deal-sum">
          <span className={`chip ${deal.stage === 'won' ? 'accent' : deal.stage === 'lost' ? 'off' : 'live'}`}>{dealStageLabel(deal.stage)}</span>
          {deal.value != null && <span className="chip solid">{inr(deal.value)}</span>}
          {deal.owner_name && <span className="chip"><Avatar name={deal.owner_name} src={deal.owner_avatar} size={20} />{deal.owner_name}</span>}
        </div>
      )}
      <form className="stack-form" onSubmit={(e) => {
        e.preventDefault();
        run(() => (deal ? updateDeal(deal.id, payload) : createDeal(payload)), (r) => { if (r.ok && !deal) close(); });
      }}>
        <fieldset disabled={!canEdit || pending} className="deal-fields">
          <div className="mod-form-row">
            <label className="field"><span>Company</span><input value={f.company} onChange={(e) => set('company', e.target.value)} maxLength={80} required placeholder="e.g. Acme Retail" autoFocus={!deal} /></label>
            <label className="field"><span>Value <small className="muted">₹, optional</small></span><input value={f.value} onChange={(e) => set('value', e.target.value.replace(/[^\d]/g, ''))} inputMode="numeric" placeholder="e.g. 450000" /></label>
          </div>
          <label className="field"><span>Contact <small className="muted">name, email or phone</small></span><input value={f.contact} onChange={(e) => set('contact', e.target.value)} maxLength={120} placeholder="Meera Joseph · meera@acme.in" /></label>
          <label className="field"><span>What they need</span><textarea value={f.need} onChange={(e) => set('need', e.target.value)} maxLength={500} rows={2} placeholder="A shopping app with payments and loyalty points" /></label>
          <div className="field"><span>Stage</span>
            <div className="seg stage-seg" role="radiogroup" aria-label="Stage">
              {DEAL_STAGES.map((s) => <button key={s} type="button" role="radio" aria-checked={f.stage === s} className={f.stage === s ? 'on' : ''} onClick={() => set('stage', s)}>{dealStageLabel(s)}</button>)}
            </div>
          </div>
          {f.stage === 'lost' && <label className="field"><span>Why was it lost?</span><input value={f.lostReason} onChange={(e) => set('lostReason', e.target.value)} maxLength={300} required placeholder="Budget moved to next year" /></label>}
          <div className="mod-form-row">
            <label className="field"><span>Next step</span><input value={f.nextStep} onChange={(e) => set('nextStep', e.target.value)} maxLength={200} placeholder="Send the proposal" /></label>
            <label className="field"><span>Follow up on</span><DateField label="Follow up on" today={today} value={f.followUpOn} clearable placeholder="No date" onChange={(v) => set('followUpOn', v)} /></label>
          </div>
          {viewer.all && <label className="field"><span>Owner</span><Select label="Owner" value={f.ownerId} onChange={(v) => set('ownerId', v)} options={people} /></label>}
        </fieldset>
        {canEdit && <button className="btn dark" disabled={pending || !f.company.trim()}>{pending ? <><Spinner />Saving…</> : deal ? 'Save deal' : <><Icon name="plus" size={16} />Add deal</>}</button>}
      </form>

      {deal && (
        <div className="deal-log">
          <h3>Activity</h3>
          {canEdit && (
            <form className="touch-form" onSubmit={(e) => { e.preventDefault(); run(() => logTouch(deal.id, kind, touch), (r) => r.ok && setTouch('')); }}>
              <div className="seg" role="radiogroup" aria-label="What happened">
                {TOUCH_KINDS.map((k) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{touchLabel(k)}</button>)}
              </div>
              <span className="touch-row">
                <input value={touch} onChange={(e) => setTouch(e.target.value)} maxLength={1000} placeholder={kind === 'call' ? 'Spoke to Meera, wants a demo Friday' : 'What happened?'} aria-label="What happened" />
                <button className="btn dark sm" disabled={pending || !touch.trim()}>{pending ? <Spinner /> : 'Log'}</button>
              </span>
            </form>
          )}
          {deal.touches.length ? (
            <ol className="touch-list">
              {deal.touches.map((t) => (
                <li key={t.id}>
                  <span className="circle xs"><Icon name={TOUCH_ICON[t.kind]} size={13} /></span>
                  <span><b>{touchLabel(t.kind)}</b> · {t.who} · <time>{fmtStamp(t.created_at, tz)}</time><p>{t.body}</p></span>
                </li>
              ))}
            </ol>
          ) : <p className="empty sm">Nothing logged yet. Log each call, email and meeting so anyone can pick the deal up.</p>}
          {deal.lost_reason && deal.stage === 'lost' && <p className="banner note"><Icon name="note" size={15} />Lost: {deal.lost_reason}</p>}
          <div className="deal-actions">
            {deal.stage === 'won' && (deal.project_id
              ? <Link className="btn ghost sm" href={`/projects/${deal.project_id}`}><Icon name="briefcase" size={15} />Open the project</Link>
              : viewer.boss && <button type="button" className="btn dark sm" disabled={pending} onClick={() => run(() => dealToProject(deal.id))}><Icon name="briefcase" size={15} />Make it a client project</button>)}
            {(viewer.all || deal.created_by === viewer.id) && (sure
              ? <button type="button" className="btn dark sm" autoFocus disabled={pending} onBlur={() => !pending && setSure(false)} onClick={() => run(() => deleteDeal(deal.id), (r) => r.ok && close())}><Icon name="trash" size={14} />Remove deal?</button>
              : <button type="button" className="btn ghost sm" onClick={() => setSure(true)}><Icon name="trash" size={14} />Remove</button>)}
          </div>
        </div>
      )}
    </Modal>
  );
}
