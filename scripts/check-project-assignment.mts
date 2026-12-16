import assert from 'node:assert/strict';
import { assignedProjectModules } from '../src/lib/project-assignment.ts';
import { projectWork } from '../src/lib/project-work.ts';

const owners = [{ id: 'adil', name: 'Adil', lead: true }, { id: 'member', name: 'Team member', lead: false }];
const task = (id: number, ownerId: string | null, progress: number) => ({ id, name: `Task ${id}`, details: 'Phase 1: Implementation',
  status: progress === 100 ? 'done' as const : 'building' as const, progress, due_on: null, owner: ownerId ? { id: ownerId, name: ownerId } : null });
const phase = { ...task(0, null, 90), name: 'Phase 1 - Implementation', details: 'Phase overview' };
const original = [phase, task(1, 'adil', 100), task(2, 'member', 40), task(3, 'outsider', 100), task(4, null, 100)];
const visible = assignedProjectModules(original, owners);
assert.deepEqual(visible.map((m) => m.id), [0, 2], 'lead personal tasks, unassigned tasks and other teams are excluded');
assert.equal(visible[0].progress, 0, 'unassigned phase progress cannot inflate assigned work');
assert.equal(original[0].progress, 90, 'filtering never changes saved work');
assert.equal(projectWork(visible, []).percent, 40, 'only team tasks contribute to phase progress');
const expandedTeam = [...owners, { id: 'member2', name: 'Second member', lead: false }];
const combined = assignedProjectModules([...original, task(5, 'member2', 100)], expandedTeam);
assert.equal(projectWork(combined, []).percent, 70, 'team task progress combines work across members');
assert.equal(projectWork(combined, []).steps[0].children?.length, 2, 'one phase contains a collective team task list');
assert.deepEqual(assignedProjectModules(original, []).map((m) => m.id), [0], 'no eligible owners exposes only the phase structure');
assert.deepEqual(assignedProjectModules([], owners), []);
console.log('project assignment checks pass');
