// FILE: server/test/constraintImpact.test.js  (run by `npm test`)
// Tests services/constraintImpact.js: which itineraries a constraint hits (IST day boundaries) and the
// re-check that runs when a constraint is created, edited or withdrawn (with a fake transaction).

import test from 'node:test';
import assert from 'node:assert/strict';
import { impactOf, lockGroups, recheckConstraint } from '../src/services/constraintImpact.js';

const constraint = { id: '1', state: 'Rajasthan', city: 'Jaipur',
  start_date: '2027-02-02', end_date: '2027-02-04', reason: 'Travel restriction', status: 'active' };
const leg = { seq: 1, mode: 'bus', from_state: 'Maharashtra', from_city: 'Pune',
  to_state: 'Rajasthan', to_city: 'Jaipur', depart_at: '2027-02-01T18:00:00+05:30',
  arrive_at: '2027-02-02T00:15:00+05:30' };

test('matches arrival on the first restricted date in IST', () => {
  assert.equal(impactOf([leg], null, constraint).active, true);
});
test('matches departure from the restricted region on the last day', () => {
  const from = { ...leg, from_state: 'Rajasthan', from_city: 'Jaipur', to_state: 'Delhi',
    to_city: 'Delhi', depart_at: '2027-02-04T23:59:00+05:30', arrive_at: '2027-02-05T06:00:00+05:30' };
  assert.equal(impactOf([from], null, constraint).active, true);
});
test('other city is not notified; state-wide constraint matches', () => {
  assert.equal(impactOf([{ ...leg, to_city: 'Jodhpur' }], null, constraint), null);
  assert.equal(impactOf([{ ...leg, to_city: 'Jodhpur' }], null, { ...constraint, city: null }).active, true);
});
test('withdrawal or moving a restriction clears previous impact', () => {
  assert.equal(impactOf([leg], constraint, { ...constraint, status: 'withdrawn' }).active, false);
  assert.equal(impactOf([leg], constraint, { ...constraint, city: 'Jodhpur' }).active, false);
});
test('arrival after inclusive range does not match', () => {
  assert.equal(impactOf([{ ...leg, arrive_at: '2027-02-05T00:01:00+05:30' }], null, constraint), null);
});

// A small query-recording fake, not a substitute for a real PostgreSQL test.
function fixture(activeConstraints) {
  const calls = [];
  const tx = { async query(sql, params = []) {
    calls.push({ sql, params });
    if (sql.includes('FROM constraints WHERE')) return { rows: activeConstraints };
    if (sql.includes('FROM itineraries WHERE')) return { rows: [
      { id: 10, group_id: 7, submitted_at: '2026-12-01T00:00:00Z' },
      { id: 11, group_id: 8, submitted_at: '2026-12-01T00:00:00Z' }
    ] };
    if (sql.includes('FROM itinerary_legs')) return { rows: [params[0] === 10 ? leg : { ...leg, to_city: 'Jodhpur' }] };
    return { rows: [] };
  } };
  return { tx, calls };
}
test('recheck flags affected itinerary without revoking approval and sends scoped notices', async () => {
  const { tx, calls } = fixture([constraint]);
  await lockGroups(tx);
  await recheckConstraint(tx, { before: null, after: constraint, changeId: '9' });
  assert.match(calls[0].sql, /ORDER BY id FOR UPDATE/);
  const updates = calls.filter(c => c.sql.startsWith('UPDATE itineraries'));
  assert.deepEqual(updates.map(c => c.params), [[10, 'Failed'], [11, 'Passed']]);
  assert.ok(updates.every(c => !c.sql.includes('approved_by') && !c.sql.includes('SET status')));
  const notices = calls.filter(c => c.sql.includes('INSERT INTO constraint_notifications'));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].params[3], 7);
  assert.match(notices[0].sql, /r.code = 'rep'/);
  assert.match(notices[0].sql, /a.kind = 'committee'/);
  assert.match(notices[0].sql, /ON CONFLICT .* DO NOTHING/);
});
test('withdrawal clears flag but a different active constraint still fails auto-check', async () => {
  const other = { ...constraint, id: '2' };
  const { tx, calls } = fixture([other]);
  await recheckConstraint(tx, { before: constraint, after: { ...constraint, status: 'withdrawn' }, changeId: '10' });
  assert.deepEqual(calls.find(c => c.sql.startsWith('UPDATE itineraries')).params, [10, 'Failed']);
  assert.equal(calls.find(c => c.sql.includes('INSERT INTO constraint_impacts')).params[2], false);
});
