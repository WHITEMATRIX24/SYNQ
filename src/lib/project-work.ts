import { moduleLabel, modulesPercent } from './format.ts';
import type { ModuleStatus } from './types';

type Module = { id: number; name: string; details: string | null; status: ModuleStatus; progress: number; due_on: string | null; owner: { name: string } | null };
type Target = { id: number; title: string; milestone: string; done_on: string | null; owner?: { name: string } };
export type WorkStep = { id: string; title: string; details: string | null; status: string; progress: number; done: boolean; owner: string | null; date: string | null; children?: WorkStep[] };

/** Modules are the detailed work plan; sprint targets are the fallback, never counted a second time. */
export function projectWork(modules: Module[], targets: Target[]) {
  let steps: WorkStep[];
  if (modules.length) {
    steps = modules.map((m) => ({ id: `module-${m.id}`, title: m.name, details: m.details, status: moduleLabel(m.status), progress: m.progress,
      done: m.status === 'done', owner: m.owner?.name ?? null, date: m.due_on }));
  } else {
    // A carried target is one step. Preserve its first position and any recorded completion.
    const unique = new Map<string, Target>();
    for (const t of targets) {
      const key = `${t.milestone}:${t.title.trim().toLowerCase()}`;
      if (!unique.has(key) || (!unique.get(key)!.done_on && t.done_on)) unique.set(key, t);
    }
    steps = [...unique.values()].map((t) => ({ id: `target-${t.id}`, title: t.title, details: null, status: t.done_on ? 'Done' : 'Planned',
      progress: t.done_on ? 100 : 0, done: !!t.done_on, owner: t.owner?.name ?? null, date: t.done_on }));
  }
  const phases = steps.filter((s) => /^Phase\s+\d+\s*[-–:]/i.test(s.title));
  if (phases.length) {
    const assigned = new Set<string>();
    const grouped = phases.sort((a, b) => Number(a.title.match(/\d+/)![0]) - Number(b.title.match(/\d+/)![0])).map((phase) => {
      const number = phase.title.match(/\d+/)![0];
      const children = steps.filter((s) => !phases.includes(s) && s.details?.match(/^Phase\s+(\d+)[.:]\s*/i)?.[1] === number)
        .map((s) => { assigned.add(s.id); return { ...s, details: s.details!.replace(/^Phase\s+\d+[.:]\s*/i, '') }; });
      if (!children.length) return { ...phase, children };
      const done = children.every((s) => s.done);
      return { ...phase, children, progress: modulesPercent(children), done,
        status: done ? 'Done' : children.some((s) => s.progress > 0 || s.status !== 'Planned') ? 'In progress' : 'Planned' };
    });
    steps = [...grouped, ...steps.filter((s) => !phases.includes(s) && !assigned.has(s.id))];
  }
  const completed = steps.filter((s) => s.done).length;
  return { steps, completed, total: steps.length, percent: steps.length ? modulesPercent(steps) : 0,
    source: phases.length ? 'phases' : modules.length ? 'modules' : 'sprint tasks' };
}
