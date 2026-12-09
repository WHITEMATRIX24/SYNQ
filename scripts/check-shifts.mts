// Shifts that run past midnight stay live; forgotten ones become missed punch-outs.
// Run: node --experimental-strip-types scripts/check-shifts.mts
import assert from 'node:assert/strict';
import { isLive, workedMs } from '../src/lib/format.ts';

const day = (s: string) => Date.parse(`2026-12-09T${s}:00+05:30`), next = (s: string) => Date.parse(`2026-12-10T${s}:00+05:30`);
const iso = (ms: number) => new Date(ms).toISOString();

// a team lead: 9 am to 6 pm, back at 10 pm, still working after midnight
const lead = { punch_in: iso(day('09:00')), out_1: iso(day('18:00')), in_2: iso(day('22:00')), punch_out: null };
assert.equal(isLive(lead, next('02:00')), true, 'second shift is live at 2 am (counted from 10 pm, not 9 am)');
assert.equal(isLive(lead, next('14:30')), false, 'still open 16.5 h after 10 pm: a missed punch-out');
assert.equal(workedMs(lead, next('02:00')) / 36e5, 13, '9 h + 4 h, the break left out');

const night = { punch_in: iso(day('22:00')), punch_out: null };
assert.equal(isLive(night, next('01:00')), true, 'anyone can work past midnight');
assert.equal(isLive({ ...night, punch_out: iso(next('02:00')) }, next('03:00')), false, 'a closed shift is never live');
console.log('shift checks pass');
