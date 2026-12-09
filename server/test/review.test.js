// FILE: server/test/review.test.js  (run by `npm test`)
// Tests middleware/accessControl.js: which roles may approve itineraries, and group scope per role.

import test from 'node:test';
import assert from 'node:assert/strict';
import { requireRole, canAccessGroup } from '../src/middleware/accessControl.js';

function response() {
  return { statusCode: 200, status(n) { this.statusCode = n; return this; }, json() { return this; } };
}

for (const [role, expected] of [['fellow',403], ['committee',200], ['head',200], ['rep',403], ['warden',403], [null,401]]) {
  test(`Approval permission: ${role ?? 'anonymous'}`, () => {
    const res = response();
    let allowed = false;
    requireRole('committee','head')({ user: role ? { role } : null }, res, () => { allowed = true; });
    assert.equal(res.statusCode, expected);
    assert.equal(allowed, expected === 200);
  });
}

test('Rep can only access own group', async () => {
  const user = { role: 'rep', group_id: 7 };
  assert.equal(await canAccessGroup(null, user, 7), true);
  assert.equal(await canAccessGroup(null, user, 8), false);
});

test('Committee scope uses database assignment', async () => {
  const db = { query: async (_sql, params) => ({ rows: params[1] === 7 ? [{group_id: 7}] : [] }) };
  const user = { role: 'committee', id: 1 };
  assert.equal(await canAccessGroup(db, user, 7), true);
  assert.equal(await canAccessGroup(db, user, 8), false);
});

test('Head has group access; warden does not', async () => {
  assert.equal(await canAccessGroup(null, {role:'head'}, 7), true);
  assert.equal(await canAccessGroup(null, {role:'warden'}, 7), false);
});
