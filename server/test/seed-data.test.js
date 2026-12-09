// FILE: server/test/seed-data.test.js  (run by `npm test`) - checks the shape of the seed data in db/seed-data.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSeed, GROUP_COUNT, MEMBERS_PER_GROUP } from '../db/seed-data.js';

test('seed builds 24 groups, each with a rep, 5 members with a housing block, and a committee member; no Fellows or wardens', () => {
  const seed = buildSeed();
  assert.equal(GROUP_COUNT, 24);
  assert.equal(seed.groups.length, 24);
  assert.equal(new Set(seed.groups.map((g) => g.code)).size, 24);
  assert.equal(new Set(seed.members.map((m) => m.email)).size, 24 * MEMBERS_PER_GROUP);
  assert.ok(!seed.users.some((u) => ['fellow', 'warden'].includes(u.role)), 'no Fellows or wardens');
  for (const g of seed.groups) {
    assert.ok(seed.users.some((u) => u.role === 'rep' && u.group === g.code), `${g.code} has a rep`);
    assert.equal(seed.members.filter((m) => m.group === g.code && m.is_rep).length, 1, `${g.code} has one rep member`);
    const kinds = seed.assignments.filter((a) => a.group === g.code).map((a) => a.kind);
    assert.deepEqual(kinds, ['committee']);
    assert.ok(seed.members.filter((m) => m.group === g.code).every((m) => m.housing_block), `${g.code} members have blocks`);
  }
});

test('every seeded leg arrives after it departs', () => {
  for (const it of buildSeed().itineraries) {
    for (const leg of it.legs) {
      assert.ok(new Date(leg.arrive_at) > new Date(leg.depart_at));
    }
  }
});
