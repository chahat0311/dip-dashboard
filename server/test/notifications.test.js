// FILE: server/test/notifications.test.js  (run by `npm test`) - tests the c7-notifications routes and helpers.

// N1 (C7 in-app notifications): role rules, ownership and the createNotification helper.
// Runs against an in-memory fake of the database, so no Postgres is needed (same approach as the other route tests).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { createNotificationRouter } from '../src/components/c7-notifications/index.js';
import { createNotification, notifyGroupReps } from '../src/components/c7-notifications/notification.service.js';

function createFakeDb() {
  const rows = [];
  const calls = [];
  let nextId = 1;
  const db = {
    rows,
    calls,
    add(userId, body, readAt = null) {
      rows.push({
        id: String(nextId++), user_id: userId, kind: 'test', subject_type: null, subject_id: null,
        body, read_at: readAt, emailed_at: null, created_at: new Date(2026, 0, nextId).toISOString(),
      });
    },
    async query(sql, params) {
      calls.push({ sql, params });
      const publicRow = ({ user_id: _u, ...rest }) => rest;
      if (sql.includes('INSERT INTO notifications') && sql.includes('VALUES')) {
        const [userId, kind, subjectType, subjectId, body] = params;
        db.add(userId, body);
        Object.assign(rows.at(-1), { kind, subject_type: subjectType, subject_id: subjectId });
        return { rows: [publicRow(rows.at(-1))], rowCount: 1 };
      }
      if (sql.includes('count(*)')) {
        return { rows: [{ n: rows.filter((r) => r.user_id === params[0] && !r.read_at).length }] };
      }
      if (sql.includes('ORDER BY created_at DESC')) {
        const mine = rows.filter((r) => r.user_id === params[0])
          .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, params[1]);
        return { rows: mine.map(publicRow) };
      }
      if (sql.includes('COALESCE(read_at')) {
        const row = rows.find((r) => r.id === String(params[0]) && r.user_id === params[1]);
        if (row && !row.read_at) row.read_at = new Date().toISOString();
        return { rows: row ? [publicRow(row)] : [] };
      }
      if (sql.includes('read_at IS NULL')) {
        const todo = rows.filter((r) => r.user_id === params[0] && !r.read_at);
        todo.forEach((r) => { r.read_at = new Date().toISOString(); });
        return { rows: [], rowCount: todo.length };
      }
      throw new Error(`unexpected SQL in test: ${sql}`);
    },
  };
  return db;
}

// The real app sets req.user from the session cookie; here a header stands in for it.
function makeApp(db) {
  const app = express();
  app.use((req, _res, next) => {
    const role = req.get('x-test-role');
    req.user = role ? { id: Number(req.get('x-test-user')), role } : null;
    next();
  });
  app.use('/api/v1/notifications', createNotificationRouter(db));
  return app;
}
const as = (_unused, role, id) => (req) => req.set('x-test-role', role).set('x-test-user', String(id));

describe('notification role rules', () => {
  for (const [role, expected] of [['rep', 200], ['committee', 200], ['head', 200], ['fellow', 403], ['warden', 403]]) {
    test(`GET /notifications as ${role} -> ${expected}`, async () => {
      const db = createFakeDb();
      const res = await as(null, role, 1)(request(makeApp(db)).get('/api/v1/notifications'));
      assert.equal(res.status, expected);
      if (expected === 403) {
        assert.equal(res.body.error.code, 'FORBIDDEN');
        assert.equal(db.calls.length, 0, 'a warden request must not reach the database');
      }
    });
  }

  test('signed-out request -> 401', async () => {
    const res = await request(makeApp(createFakeDb())).get('/api/v1/notifications');
    assert.equal(res.status, 401);
  });

  test('warden cannot mark anything read either', async () => {
    const db = createFakeDb();
    db.add(5, 'x');
    const app = makeApp(db);
    assert.equal((await as(null, 'warden', 5)(request(app).post('/api/v1/notifications/1/read'))).status, 403);
    assert.equal((await as(null, 'warden', 5)(request(app).post('/api/v1/notifications/mark-all-read'))).status, 403);
  });
});

describe('notification endpoints', () => {
  test('lists only my notices, newest first, with the unread count', async () => {
    const db = createFakeDb();
    db.add(1, 'older mine');
    db.add(2, 'someone else');
    db.add(1, 'newer mine');
    db.add(1, 'already read', '2026-01-01T00:00:00Z');
    const res = await as(null, 'rep', 1)(request(makeApp(db)).get('/api/v1/notifications'));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.items.map((n) => n.body), ['already read', 'newer mine', 'older mine']);
    assert.equal(res.body.unread_count, 2);
    assert.ok(res.body.items.every((n) => !('user_id' in n)));
  });

  test('marks one of mine read, and returns the new unread count', async () => {
    const db = createFakeDb();
    db.add(1, 'a');
    db.add(1, 'b');
    const res = await as(null, 'committee', 1)(request(makeApp(db)).post('/api/v1/notifications/1/read'));
    assert.equal(res.status, 200);
    assert.ok(res.body.notification.read_at);
    assert.equal(res.body.unread_count, 1);
  });

  test("someone else's notification -> 404 and stays unread", async () => {
    const db = createFakeDb();
    db.add(2, 'not yours');
    const res = await as(null, 'rep', 1)(request(makeApp(db)).post('/api/v1/notifications/1/read'));
    assert.equal(res.status, 404);
    assert.equal(db.rows[0].read_at, null);
  });

  test('unknown or malformed id -> 404', async () => {
    const db = createFakeDb();
    const app = makeApp(db);
    assert.equal((await as(null, 'rep', 1)(request(app).post('/api/v1/notifications/999/read'))).status, 404);
    assert.equal((await as(null, 'rep', 1)(request(app).post('/api/v1/notifications/abc/read'))).status, 404);
  });

  test('mark-all-read touches only my unread notices', async () => {
    const db = createFakeDb();
    db.add(1, 'a');
    db.add(1, 'b');
    db.add(2, 'other user');
    const res = await as(null, 'committee', 1)(request(makeApp(db)).post('/api/v1/notifications/mark-all-read'));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { updated: 2, unread_count: 0 });
    assert.equal(db.rows.find((r) => r.user_id === 2).read_at, null);
  });
});

describe('createNotification helper', () => {
  test('inserts a notice and returns it', async () => {
    const db = createFakeDb();
    const n = await createNotification(db, {
      userId: 3, kind: 'ticket_flagged', subjectType: 'ticket', subjectId: 12, body: '  Ticket flagged  ',
    });
    assert.equal(n.kind, 'ticket_flagged');
    assert.equal(n.body, 'Ticket flagged');
    assert.equal(db.rows[0].user_id, 3);
  });

  test('rejects missing kind, body or user', async () => {
    const db = createFakeDb();
    await assert.rejects(() => createNotification(db, { userId: 1, kind: '', body: 'x' }), TypeError);
    await assert.rejects(() => createNotification(db, { userId: 1, kind: 'k', body: '  ' }), TypeError);
    await assert.rejects(() => createNotification(db, { userId: 'abc', kind: 'k', body: 'x' }), TypeError);
    assert.equal(db.calls.length, 0);
  });

  test('notifyGroupReps validates the group id', async () => {
    await assert.rejects(() => notifyGroupReps(createFakeDb(), 'x', { kind: 'k', body: 'b' }), TypeError);
  });
});
