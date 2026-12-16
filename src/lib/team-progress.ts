import type { ModuleStatus } from './types';

export type ProgressTask = { status: ModuleStatus; progress: number; due_on: string | null };
export function summarizeTeamProgress(tasks: ProgressTask[], today: string) {
  return { total: tasks.length, completed: tasks.filter((t) => t.status === 'done').length,
    working: tasks.filter((t) => t.status === 'building').length,
    pending: tasks.filter((t) => t.status === 'planned').length,
    testing: tasks.filter((t) => t.status === 'testing').length,
    held: tasks.filter((t) => t.status === 'on_hold').length,
    overdue: tasks.filter((t) => t.status !== 'done' && t.due_on && t.due_on < today).length,
    percent: tasks.length ? Math.round(tasks.reduce((n, t) => n + t.progress, 0) / tasks.length) : 0 };
}

export function taskProgressChanged(before: ProgressTask & { owner_id: string | null }, after: ProgressTask & { owner_id: string | null }) {
  return before.status !== after.status || before.progress !== after.progress || before.owner_id !== after.owner_id || before.due_on !== after.due_on;
}

export function notificationRecipients(actorId: string, leadIds: string[], assignedOwnerId?: string | null) {
  return [...new Set([...leadIds, ...(assignedOwnerId ? [assignedOwnerId] : [])])].filter((id) => id !== actorId);
}
