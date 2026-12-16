'use client';

import { useState } from 'react';
import { recordProjectWork } from '@/app/actions';
import type { ModuleView } from '@/lib/data';
import { isPhase } from '@/lib/project-assignment';
import { MODULE_STATUSES, moduleLabel } from '@/lib/format';
import type { ModuleStatus } from '@/lib/types';
import { Select } from './pickers';
import { Spinner } from './client';
import { useRun } from './sprint-ui';

export function WorkReportForm({ projectId, modules, phases }: { projectId: number; modules: ModuleView[]; phases: { id: number; name: string }[] }) {
  const [pending, run] = useRun();
  const [taskId, setTaskId] = useState('');
  const [phaseId, setPhaseId] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [status, setStatus] = useState<ModuleStatus>('done');
  const [progress, setProgress] = useState(100);
  return <form className="stack-form" onSubmit={(event) => {
    event.preventDefault();
    run(async () => {
      const result = await recordProjectWork({ projectId, moduleId: taskId ? Number(taskId) : null, phaseId: phaseId ? Number(phaseId) : null, title, summary, status, progress });
      if (result.moduleId) setTaskId(String(result.moduleId));
      return result;
    }, (result) => {
      if (result.ok) { setSummary(''); setTitle(''); }
    });
  }}>
    <label className="field"><span>Task</span><Select label="Task to report" value={taskId} options={[
      { value: '', label: 'Record other work I did' }, ...modules.filter((m) => !isPhase(m.name)).map((m) => ({ value: String(m.id), label: m.name })),
    ]} onChange={(id) => {
      setTaskId(id); const task = modules.find((m) => String(m.id) === id);
      setStatus(task?.status ?? 'done'); setProgress(task?.progress ?? 100);
    }} /></label>
    {!taskId && <>
      <label className="field"><span>Task name</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required placeholder="What did you work on?" /></label>
      {phases.length > 0 && <label className="field"><span>Phase</span><Select label="Work phase" value={phaseId} placeholder="Choose a phase" options={phases.map((p) => ({ value: String(p.id), label: p.name }))} onChange={setPhaseId} /></label>}
    </>}
    <label className="field"><span>Work completed / update</span><textarea value={summary} onChange={(e) => setSummary(e.target.value)} maxLength={400} rows={3} required placeholder="Describe what you did and the result" /></label>
    <div className="mod-form-row">
      <label className="field"><span>Status</span><Select label="Work status" value={status} options={MODULE_STATUSES.map((s) => ({ value: s, label: moduleLabel(s) }))}
        onChange={(v) => { setStatus(v as ModuleStatus); if (v === 'done') setProgress(100); }} /></label>
      <label className="field"><span>Progress: {progress}%</span><input type="range" min={0} max={100} step={5} value={progress}
        onChange={(e) => { const value = Number(e.target.value); setProgress(value); if (value < 100 && status === 'done') setStatus('building'); }} /></label>
    </div>
    <button className="btn dark" disabled={pending || !summary.trim() || (!taskId && (!title.trim() || (phases.length > 0 && !phaseId)))}>{pending ? <Spinner /> : 'Save work update'}</button>
  </form>;
}
