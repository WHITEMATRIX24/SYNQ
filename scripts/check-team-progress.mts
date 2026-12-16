import assert from 'node:assert/strict';
import { notificationRecipients, summarizeTeamProgress, taskProgressChanged } from '../src/lib/team-progress.ts';

const tasks = [
  { status: 'planned' as const, progress: 0, due_on: '2026-12-15' },
  { status: 'building' as const, progress: 50, due_on: '2026-12-16' },
  { status: 'testing' as const, progress: 90, due_on: null },
  { status: 'done' as const, progress: 100, due_on: '2026-12-10' },
  { status: 'on_hold' as const, progress: 10, due_on: '2026-12-14' },
];
const stats = summarizeTeamProgress(tasks, '2026-12-16');
assert.deepEqual(stats, { total: 5, completed: 1, working: 1, pending: 1, testing: 1, held: 1, overdue: 2, percent: 50 });
assert.equal(summarizeTeamProgress([], '2026-12-16').percent, 0);
assert.equal(summarizeTeamProgress([tasks[3]], '2026-12-16').overdue, 0, 'completed tasks never become overdue');
assert.equal(summarizeTeamProgress([tasks[1]], '2026-12-16').overdue, 0, 'due today is not overdue');
assert.deepEqual(notificationRecipients('adil', ['adil', 'lead2', 'lead2'], 'member'), ['lead2', 'member']);
assert.deepEqual(notificationRecipients('member', ['adil', 'adil'], 'member'), ['adil'], 'no self-notification or duplicate recipients');
const before = { ...tasks[0], owner_id: 'member' };
assert.equal(taskProgressChanged(before, { ...before }), false, 'unchanged saves do not generate task update alerts');
assert.equal(taskProgressChanged(before, { ...before, progress: 10 }), true);
assert.equal(taskProgressChanged(before, { ...before, status: 'building' }), true);
assert.equal(taskProgressChanged(before, { ...before, owner_id: 'member2' }), true);
assert.equal(taskProgressChanged(before, { ...before, due_on: null }), true);
console.log('team progress and notification checks pass');
