// S7.4 tests: the May geotag purge rule, the purge itself and the Head-only routes.
// The database is an in-memory fake, so no Postgres is needed.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import {
  catchUpScheduledPurge, inSeason, isPurgeMonth, nextScheduledPurge, purgeCutoff, purgeGeotags, seasonYear,
} from '../src/services/retention.js';
import { createRetentionRouter } from '../src/controllers/retention.js';

// India time is UTC+5:30, so 1 May 00:00 IST is 30 April 18:30 UTC.
const IST = (s) => new Date(`${s}+05:30`);

describe('purge rule (India time)', () => {
  test('the season is February to April', () => {
    assert.equal(inSeason(IST('2027-01-31T23:59:00')), false);
    assert.equal(inSeason(IST('2027-02-01T00:00:00')), true);
    assert.equal(inSeason(IST('2027-04-30T23:59:00')), true);
    assert.equal(inSeason(IST('2027-05-01T00:00:00')), false);
  });

  test('in May (and any time outside the season) every geotag up to now is purged', () => {
    const now = IST('2027-05-01T00:30:00');
    assert.equal(purgeCutoff(now).toISOString(), now.toISOString());
    const december = IST('2026-12-02T18:00:00');
    assert.equal(purgeCutoff(december).toISOString(), december.toISOString());
  });

  test('during the season only geotags from before 1 February are purged', () => {
    assert.equal(purgeCutoff(IST('2027-03-15T10:00:00')).toISOString(), IST('2027-02-01T00:00:00').toISOString());
  });

  test('season year and purge month follow India time, not UTC', () => {
    const lateApril = new Date('2027-04-30T18:00:00Z'); // 23:30 IST on 30 April
    const earlyMay = new Date('2027-04-30T19:00:00Z'); //  00:30 IST on 1 May
    assert.equal(isPurgeMonth(lateApril), false);
    assert.equal(isPurgeMonth(earlyMay), true);
    assert.equal(seasonYear(earlyMay), 2027);
    assert.equal(seasonYear(IST('2027-01-10T12:00:00')), 2026);
  });

  test('the next automatic purge is 00:30 IST on 1 May', () => {
    assert.equal(nextScheduledPurge(IST('2026-12-02T12:00:00')).toISOString(), IST('2027-05-01T00:30:00').toISOString());
    assert.equal(nextScheduledPurge(IST('2027-05-01T00:30:00')).toISOString(), IST('2028-05-01T00:30:00').toISOString());
  });
});

// ---------- fake database ----------

function fakePool({ checkins = [], scheduledDone = [], failDelete = false } = {}) {
  const state = { checkins: [...checkins], runs: [], adminLog: [], scheduledDone: new Set(scheduledDone) };
  const query = async (sql, params = []) => {
    const s = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(s)) return { rows: [] };
    if (s.startsWith('INSERT INTO retention_runs')) {
      const [trigger, season, cutoff, startedBy] = params;
      const failed = s.includes("'failed'");
      if (!failed && trigger === 'scheduled' && state.scheduledDone.has(season)) return { rows: [] };
      const run = {
        id: state.runs.length + 1, kind: 'geotag_purge', trigger, season_year: season, cutoff,
        status: failed ? 'failed' : 'running', checkins_deleted: 0, photos_deleted: 0, photos_failed: 0,
        started_by: startedBy, started_at: params[4], error: failed ? params[5] : null,
      };
      state.runs.push(run);
      if (!failed && trigger === 'scheduled') state.scheduledDone.add(season);
      return { rows: [{ id: run.id }] };
    }
    if (s.startsWith('DELETE FROM checkins')) {
      if (failDelete) throw new Error('database is read-only');
      const gone = state.checkins.filter((c) => c.taken_at < params[0]);
      state.checkins = state.checkins.filter((c) => c.taken_at >= params[0]);
      return { rowCount: gone.length, rows: gone.map((c) => ({ photo_key: c.photo_key ?? null })) };
    }
    if (s.startsWith("UPDATE retention_runs SET status = 'done'")) {
      Object.assign(state.runs[params[0] - 1], { status: 'done', checkins_deleted: params[1] });
      return { rows: [] };
    }
    if (s.startsWith('UPDATE retention_runs SET photos_deleted')) {
      Object.assign(state.runs[params[0] - 1], { photos_deleted: params[1], photos_failed: params[2] });
      return { rows: [] };
    }
    if (s.startsWith('INSERT INTO admin_action_log')) {
      state.adminLog.push({ actor_id: params[0], target_id: params[1] });
      return { rows: [] };
    }
    if (s.includes('FROM retention_runs r') && s.includes('WHERE r.id')) {
      return { rows: state.runs.filter((r) => r.id === params[0]) };
    }
    if (s.includes('FROM retention_runs r')) return { rows: [...state.runs].reverse() };
    if (s.startsWith('SELECT count(*)::int AS checkins')) {
      const old = state.checkins.filter((c) => c.taken_at < params[0]);
      return { rows: [{ checkins: old.length, photos: old.filter((c) => c.photo_key).length, oldest: null }] };
    }
    throw new Error(`fake pool: unexpected SQL: ${s}`);
  };
  // A rolled-back transaction must leave no trace, so connect() works on a copy and keeps it only on COMMIT.
  const connect = async () => {
    const snapshot = structuredClone({ ...state, scheduledDone: [...state.scheduledDone] });
    return {
      query: async (sql, params) => {
        if (/^\s*ROLLBACK/.test(sql)) {
          Object.assign(state, snapshot, { scheduledDone: new Set(snapshot.scheduledDone) });
        }
        return query(sql, params);
      },
      release() {},
    };
  };
  return { query, connect, state };
}

const geotag = (iso, photo_key = null) => ({ taken_at: new Date(iso), photo_key });

describe('purgeGeotags', () => {
  test('a manual purge in December deletes every geotag and records who ran it', async () => {
    const pool = fakePool({ checkins: [geotag('2026-03-01T10:00:00Z'), geotag('2026-11-30T10:00:00Z')] });
    const run = await purgeGeotags(pool, { trigger: 'manual', startedBy: 7, now: IST('2026-12-02T12:00:00') });
    assert.equal(run.status, 'done');
    assert.equal(run.checkins_deleted, 2);
    assert.equal(run.started_by, 7);
    assert.equal(pool.state.checkins.length, 0);
    assert.deepEqual(pool.state.adminLog, [{ actor_id: 7, target_id: '1' }]);
  });

  test('a purge during the season keeps this season and deletes last season', async () => {
    const pool = fakePool({ checkins: [geotag('2026-04-10T10:00:00Z'), geotag('2027-02-05T10:00:00Z')] });
    const run = await purgeGeotags(pool, { trigger: 'manual', startedBy: 7, now: IST('2027-03-01T09:00:00') });
    assert.equal(run.checkins_deleted, 1);
    assert.deepEqual(pool.state.checkins.map((c) => c.taken_at.toISOString()), ['2027-02-05T10:00:00.000Z']);
  });

  test('photo files are deleted too, and a failed file delete is counted, not hidden', async () => {
    const pool = fakePool({
      checkins: [geotag('2027-03-01T10:00:00Z', 'photos/a.jpg'), geotag('2027-03-02T10:00:00Z', 'photos/b.jpg'),
        geotag('2027-03-03T10:00:00Z')],
    });
    const removed = [];
    const removeObject = async (key) => {
      if (key === 'photos/b.jpg') throw new Error('bucket unavailable');
      removed.push(key);
    };
    const run = await purgeGeotags(pool, { trigger: 'scheduled', now: IST('2027-05-01T00:30:00'), removeObject });
    assert.equal(run.checkins_deleted, 3);
    assert.equal(run.photos_deleted, 1);
    assert.equal(run.photos_failed, 1);
    assert.deepEqual(removed, ['photos/a.jpg']);
    assert.equal(pool.state.adminLog.length, 0, 'automatic runs have no actor to log');
  });

  test('the automatic purge runs only once per season', async () => {
    const pool = fakePool({ checkins: [geotag('2027-03-01T10:00:00Z')] });
    const first = await purgeGeotags(pool, { trigger: 'scheduled', now: IST('2027-05-01T00:30:00') });
    const second = await purgeGeotags(pool, { trigger: 'scheduled', now: IST('2027-05-03T08:00:00') });
    assert.equal(first.status, 'done');
    assert.equal(second, null);
    assert.equal(pool.state.runs.length, 1);
  });

  test('a failed purge deletes nothing and is recorded as failed', async () => {
    const pool = fakePool({ checkins: [geotag('2027-03-01T10:00:00Z')], failDelete: true });
    const run = await purgeGeotags(pool, { trigger: 'manual', startedBy: 7, now: IST('2027-06-01T10:00:00') });
    assert.equal(run.status, 'failed');
    assert.match(run.error, /read-only/);
    assert.equal(pool.state.checkins.length, 1);
    assert.equal(pool.state.adminLog.length, 0);
  });
});

describe('catchUpScheduledPurge', () => {
  test('does nothing outside May, so the live demo data is safe', async () => {
    const pool = fakePool({ checkins: [geotag('2026-11-30T10:00:00Z')] });
    assert.equal(await catchUpScheduledPurge(pool, { now: IST('2026-12-02T12:00:00') }), null);
    assert.equal(pool.state.checkins.length, 1);
    assert.equal(pool.state.runs.length, 0);
  });

  test('runs a missed May purge once', async () => {
    const pool = fakePool({ checkins: [geotag('2027-03-01T10:00:00Z')] });
    const run = await catchUpScheduledPurge(pool, { now: IST('2027-05-09T10:00:00') });
    assert.equal(run.trigger, 'scheduled');
    assert.equal(run.checkins_deleted, 1);
    assert.equal(await catchUpScheduledPurge(pool, { now: IST('2027-05-10T10:00:00') }), null);
  });
});

describe('retention routes (Head only)', () => {
  function makeApp(role, pool = fakePool({ checkins: [geotag('2026-11-30T10:00:00Z')] })) {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => { req.user = role ? { id: 9, role } : null; next(); });
    app.use('/api/v1', createRetentionRouter({ pool, now: () => IST('2026-12-02T12:00:00') }));
    return { app, pool };
  }

  for (const [role, status] of [[null, 401], ['rep', 403], ['committee', 403], ['fellow', 403], ['warden', 403]]) {
    test(`${role ?? 'signed-out user'} gets ${status} and nothing is deleted`, async () => {
      const { app, pool } = makeApp(role);
      assert.equal((await request(app).get('/api/v1/ops/retention')).status, status);
      assert.equal((await request(app).get('/api/v1/ops/retention/geotags/preview')).status, status);
      assert.equal((await request(app).post('/api/v1/ops/retention/geotags')).status, status);
      assert.equal(pool.state.checkins.length, 1);
    });
  }

  test('Head previews, purges and then sees the run in the list', async () => {
    const { app } = makeApp('head');
    const preview = await request(app).get('/api/v1/ops/retention/geotags/preview');
    assert.equal(preview.status, 200);
    assert.equal(preview.body.checkins, 1);
    assert.equal(preview.body.in_season, false);
    assert.equal(preview.body.next_scheduled, IST('2027-05-01T00:30:00').toISOString());

    const purge = await request(app).post('/api/v1/ops/retention/geotags');
    assert.equal(purge.status, 202);
    assert.equal(purge.body.run_id, 1);
    assert.equal(purge.body.checkins_deleted, 1);

    const list = await request(app).get('/api/v1/ops/retention');
    assert.equal(list.status, 200);
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].trigger, 'manual');
  });
});
