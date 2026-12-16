// Run: node scripts/check-project-work.mts
import assert from 'node:assert/strict';
import { projectWork } from '../src/lib/project-work.ts';

const empty = projectWork([], []);
assert.equal(empty.percent, 0);
assert.equal(empty.total, 0);

const targets = [
  { id: 1, title: 'Build login', milestone: 'mvp', done_on: null },
  { id: 2, title: ' Build LOGIN ', milestone: 'mvp', done_on: '2026-12-16' },
  { id: 3, title: 'Deploy to UAT', milestone: 'uat', done_on: null },
];
const sprint = projectWork([], targets);
assert.equal(sprint.total, 2, 'carried sprint targets count only once');
assert.equal(sprint.completed, 1, 'completion survives a carried target');
assert.equal(sprint.percent, 50);
assert.equal(sprint.steps[0].title, ' Build LOGIN ', 'completion keeps the original step position');
assert.equal(projectWork([], [...targets, { ...targets[0], id: 4 }]).percent, 50, 'a later unfinished copy cannot undo delivery');
assert.equal(projectWork([], targets.map((t) => ({ ...t, done_on: '2026-12-16' }))).percent, 100);

const modules = [
  { id: 1, name: 'Login', details: null, status: 'done' as const, progress: 100, due_on: null, owner: { name: 'Lead' } },
  { id: 2, name: 'Dashboard', details: 'Client overview', status: 'building' as const, progress: 40, due_on: '2026-12-20', owner: null },
];
const detailed = projectWork(modules, targets);
assert.equal(detailed.percent, 70, 'partial module progress updates overall progress');
assert.equal(detailed.total, 2, 'sprint targets are not counted again alongside modules');
assert.equal(detailed.completed, 1);
assert.equal(detailed.steps[0].owner, 'Lead');
assert.equal(detailed.steps[1].status, 'In progress');
assert.equal(detailed.steps[1].date, '2026-12-20');
assert.equal(detailed.source, 'modules');
const phase = (id: number, number: number) => ({ ...modules[1], id, name: `Phase ${number} - Delivery`, details: 'Short phase description', progress: 0, status: 'planned' as const });
const grouped = projectWork([
  phase(10, 2), phase(11, 1),
  { ...modules[0], id: 12, name: 'Task 1 - Login', details: 'Phase 1: Add login' },
  { ...modules[1], id: 13, details: 'Phase 1: Build dashboard' },
], []);
assert.equal(grouped.source, 'phases');
assert.equal(grouped.total, 2, 'only phases count as top-level steps');
assert.equal(grouped.steps[0].title, 'Phase 1 - Delivery', 'phases are ordered numerically');
assert.equal(grouped.steps[0].children?.length, 2);
assert.equal(grouped.steps[0].children?.[0].details, 'Add login', 'phase metadata is hidden from the client description');
assert.equal(grouped.steps[0].progress, 70, 'phase progress follows child tasks');
assert.equal(grouped.steps[0].done, false, 'partial completion does not complete a phase');
assert.equal(grouped.steps[1].children?.length, 0, 'a phase can exist before tasks are added');
assert.equal(grouped.percent, 35, 'overall progress averages phases without counting tasks twice');
const completedPhase = projectWork([phase(10, 1), { ...modules[0], details: 'Phase 1: Complete task' }], []);
assert.equal(completedPhase.completed, 1);
assert.equal(completedPhase.percent, 100);
const orphan = projectWork([phase(10, 1), { ...modules[1], details: 'Phase 9: Missing phase' }], []);
assert.equal(orphan.total, 2, 'tasks with a missing phase remain visible');
assert.equal(orphan.steps[1].title, 'Dashboard');
console.log('project work checks pass');
