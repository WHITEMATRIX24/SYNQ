'use client';
// The client portal's two interactive bits: asking for a project, and taking a waiting request back.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { requestProject, withdrawRequest } from '@/app/actions';
import { Spinner } from './client';
import { DateField } from './pickers';
import { useRun } from './sprint-ui';
import { Icon } from './views';

/** Pick up assignments and progress changes made in another staff session. */
export function WorkDataRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && !document.activeElement?.matches('input, textarea, select, [contenteditable="true"]')) router.refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}

export function RequestForm({ today }: { today: string }) {
  const [pending, run] = useRun();
  const [name, setName] = useState('');
  const [details, setDetails] = useState('');
  const [wantedBy, setWantedBy] = useState('');
  return (
    <form className="stack-form" onSubmit={(e) => {
      e.preventDefault();
      run(() => requestProject({ name, details, wantedBy: wantedBy || null }), (r) => { if (r.ok) { setName(''); setDetails(''); setWantedBy(''); } });
    }}>
      <label className="field"><span>Project name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required placeholder="e.g. Customer mobile app" />
      </label>
      <label className="field"><span>What do you need?</span>
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} maxLength={2000} rows={5} required
          placeholder="The problem to solve, who will use it, and anything it must have" />
      </label>
      <label className="field"><span>Wanted by <small className="muted">optional</small></span>
        <DateField label="Wanted by" today={today} value={wantedBy} min={today} clearable placeholder="No date in mind" onChange={setWantedBy} />
      </label>
      <button className="btn dark" disabled={pending}>{pending ? <><Spinner /> Sending…</> : <><Icon name="send" size={16} />Send request</>}</button>
    </form>
  );
}

export function WithdrawRequest({ id }: { id: number }) {
  const [pending, run] = useRun();
  const [sure, setSure] = useState(false);
  return sure ? (
    <button type="button" className="btn dark sm" autoFocus disabled={pending} onBlur={() => !pending && setSure(false)} onClick={() => run(() => withdrawRequest(id))}>
      {pending ? <Spinner /> : <Icon name="x" size={14} />}Withdraw?
    </button>
  ) : (
    <button type="button" className="btn ghost sm" onClick={() => setSure(true)}><Icon name="x" size={14} />Withdraw</button>
  );
}
