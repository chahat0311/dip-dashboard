// S4.1: rep fills in the itinerary form and submits it; status becomes Pending review.
// S4.2: the auto-check (autoCheck.js) runs on every submission and its results are stored.
// W1: it runs on the background worker; the page shows "Checking…" until it is done.
// A3 endpoints:
//   POST /groups/:gid/itineraries     Rep (own group): submit a new version
//   GET  /groups/:gid/itineraries     all versions for a group
//   GET  /itineraries/:id             one itinerary with legs and checks
//   GET  /itineraries/:id/auto-checks the auto-check results
// A group outside the caller's scope answers 404 so its data is not revealed (A3).
import { Router } from 'express';
import { requireUser } from './authController.js';
import { autoCheck } from './autoCheck.js';
import { enqueue, jobsOf, QUEUES } from './jobs/boss.js';

// ---------- Input validation (S4.1) ----------
// Only allowlisted fields are kept. Anything that cannot be stored at all is refused with 422
// and a message per field; softer problems are left to the auto-check.

export const MODES = ['train', 'bus', 'flight', 'road', 'other'];
const MAX_LEGS = 20;
const MAX_TEXT = 100;
const LABELS = {
  from_state: 'From state', from_city: 'From city', to_state: 'To state', to_city: 'To city',
  from_station: 'From station', to_station: 'To station',
};
// ISO 8601 with an explicit offset or Z, so a time is never read in the server's own time zone.
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

const text = (v) => (v === undefined || v === null ? '' : typeof v === 'string' ? v.trim() : null);
function dateTime(v) {
  if (typeof v !== 'string' || !ISO_WITH_ZONE.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function validateItinerary(body) {
  const errors = [];
  const add = (leg, field, message) => errors.push({ leg, field, message });
  const raw = body?.legs;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { legs: [], errors: [{ leg: null, field: 'legs', message: 'Add at least one leg.' }] };
  }
  if (raw.length > MAX_LEGS) {
    return { legs: [], errors: [{ leg: null, field: 'legs', message: `An itinerary can have at most ${MAX_LEGS} legs.` }] };
  }

  const legs = raw.map((r, i) => {
    const seq = i + 1;
    const leg = {};
    if (!r || typeof r !== 'object') {
      add(seq, 'legs', `Leg ${seq} is not valid.`);
      return leg;
    }
    for (const f of ['from_state', 'from_city', 'to_state', 'to_city']) {
      const v = text(r[f]);
      if (v === null || v === '') add(seq, f, `${LABELS[f]} is required.`);
      else if (v.length > MAX_TEXT) add(seq, f, `${LABELS[f]} is too long.`);
      leg[f] = v || '';
    }
    for (const f of ['from_station', 'to_station']) {
      const v = text(r[f]);
      if (v === null) add(seq, f, `${LABELS[f]} must be text.`);
      else if (v.length > MAX_TEXT) add(seq, f, `${LABELS[f]} is too long.`);
      leg[f] = v || null;
    }
    leg.mode = MODES.includes(r.mode) ? r.mode : null;
    if (!leg.mode) add(seq, 'mode', `Mode must be one of: ${MODES.join(', ')}.`);

    const train = text(r.train_no);
    if (train === null) add(seq, 'train_no', 'Train number must be text.');
    leg.train_no = train || null;
    if (leg.mode === 'train') {
      if (!leg.train_no) add(seq, 'train_no', 'Train number is required for a train leg.');
      else if (!/^\d{4,5}$/.test(leg.train_no)) add(seq, 'train_no', 'Train number should be 4 or 5 digits, e.g. 12991.');
    }

    const depart = dateTime(r.depart_at);
    const arrive = dateTime(r.arrive_at);
    if (!depart) add(seq, 'depart_at', 'Departure date and time are required.');
    if (!arrive) add(seq, 'arrive_at', 'Arrival date and time are required.');
    if (depart && arrive && arrive <= depart) add(seq, 'arrive_at', 'Arrival must be after departure.');
    leg.depart_at = depart ? depart.toISOString() : null;
    leg.arrive_at = arrive ? arrive.toISOString() : null;
    return leg;
  });
  return { legs, errors };
}

// ---------- Database queries ----------

const ITINERARY_COLUMNS = 'id, group_id, version, status, auto_check_status, submitted_at, approved_at';

export function createItineraryRepos(pool) {
  return {
    groups: {
      async isAssigned(groupId, userId) {
        const { rows } = await pool.query(
          'SELECT 1 FROM group_assignments WHERE group_id = $1 AND user_id = $2', [groupId, userId],
        );
        return rows.length > 0;
      },
    },
    constraints: {
      // S6.1 (Constraints) creates this table later. Until then there is nothing to check against.
      async listActive() {
        const { rows: [t] } = await pool.query(`SELECT to_regclass('public.constraints') AS name`);
        if (!t.name) return [];
        const { rows } = await pool.query(
          `SELECT id, state, city, start_date, end_date, reason FROM constraints WHERE status = 'active'`,
        );
        return rows;
      },
    },
    itineraries: {
      async listForGroup(groupId) {
        const { rows } = await pool.query(
          `SELECT ${ITINERARY_COLUMNS} FROM itineraries WHERE group_id = $1 ORDER BY version DESC`, [groupId],
        );
        return rows;
      },
      async findById(id) {
        const { rows } = await pool.query(`SELECT ${ITINERARY_COLUMNS} FROM itineraries WHERE id = $1`, [id]);
        return rows[0] || null;
      },
      async legs(itineraryId) {
        const { rows } = await pool.query(
          `SELECT seq, from_state, from_city, from_station, to_state, to_city, to_station,
                  mode, train_no, depart_at, arrive_at
             FROM itinerary_legs WHERE itinerary_id = $1 ORDER BY seq`,
          [itineraryId],
        );
        return rows;
      },
      async checks(itineraryId) {
        const { rows } = await pool.query(
          `SELECT rule, field, leg_seq, passed, reason, checked_at
             FROM auto_check_results WHERE itinerary_id = $1 ORDER BY passed, leg_seq NULLS FIRST, id`,
          [itineraryId],
        );
        return rows;
      },
      // One transaction: supersede the live version and insert the new one with its legs.
      // The auto-check result comes later (saveChecks), so it starts as 'Running'.
      async submit({ groupId, userId, legs }) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          // Lock the group so two submissions at once cannot take the same version number.
          await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
          const { rows: [live] } = await client.query(
            `SELECT id, status FROM itineraries WHERE group_id = $1 AND status <> 'Superseded'`, [groupId],
          );
          if (live?.status === 'Approved') {
            await client.query('ROLLBACK');
            return { conflict: 'already_approved' };
          }
          if (live) await client.query(`UPDATE itineraries SET status = 'Superseded' WHERE id = $1`, [live.id]);

          const { rows: [itinerary] } = await client.query(
            `INSERT INTO itineraries (group_id, version, status, auto_check_status, submitted_by)
             VALUES ($1, (SELECT COALESCE(MAX(version), 0) + 1 FROM itineraries WHERE group_id = $1),
                     'Pending review', 'Running', $2)
             RETURNING ${ITINERARY_COLUMNS}`,
            [groupId, userId],
          );
          for (const [i, leg] of legs.entries()) {
            await client.query(
              `INSERT INTO itinerary_legs (itinerary_id, seq, from_state, from_city, from_station,
                 to_state, to_city, to_station, mode, train_no, depart_at, arrive_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
              [itinerary.id, i + 1, leg.from_state, leg.from_city, leg.from_station, leg.to_state,
                leg.to_city, leg.to_station, leg.mode, leg.train_no, leg.depart_at, leg.arrive_at],
            );
          }
          await client.query('COMMIT');
          return { itinerary };
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      // Stores the result once. If the job runs twice, the second run changes nothing.
      async saveChecks(itineraryId, checks) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const { rowCount } = await client.query(
            `UPDATE itineraries SET auto_check_status = $2 WHERE id = $1 AND auto_check_status = 'Running'`,
            [itineraryId, checks.every((c) => c.passed) ? 'Passed' : 'Failed'],
          );
          if (rowCount) {
            for (const c of checks) {
              await client.query(
                `INSERT INTO auto_check_results (itinerary_id, rule, field, leg_seq, passed, reason)
                 VALUES ($1, $2, $3, $4, $5, $6)`,
                [itineraryId, c.rule, c.field, c.leg_seq, c.passed, c.reason],
              );
            }
          }
          await client.query('COMMIT');
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
    },
  };
}

// ---------- W1: the auto-check job ----------

// Runs the five rules on a saved itinerary and stores the result.
export async function runItineraryCheck(repos, itineraryId, now = new Date()) {
  const legs = await repos.itineraries.legs(itineraryId);
  const constraints = await repos.constraints.listActive();
  await repos.itineraries.saveChecks(itineraryId, autoCheck(legs, { constraints, now }));
}

// Called by the worker process (worker.js).
export async function registerItineraryCheckWorker(boss, pool) {
  const repos = createItineraryRepos(pool);
  await boss.work(QUEUES.itineraryCheck, { pollingIntervalSeconds: 1 }, async (arg) => {
    for (const job of jobsOf(arg)) await runItineraryCheck(repos, job.data.itineraryId);
  });
}

// ---------- Routes ----------

const notFound = (res) => res.status(404).json({ error: { code: 'not_found', message: 'Not found' } });
const parseId = (v) => (/^\d{1,9}$/.test(v) ? Number(v) : null);

export function itineraryRoutes({ repos, now = () => new Date() }) {
  const router = Router();

  async function denied(req, res) {
    await repos.accessLog.record({
      userId: req.user.id, email: req.user.email, method: req.method, path: req.originalUrl, reason: 'role_scope', ip: req.ip,
    });
    return res.status(403).json({ error: { code: 'access_denied', message: 'This page is outside your role.' } });
  }

  // Can this user read this group's itineraries?
  async function canRead(user, groupId) {
    if (user.role === 'head') return true;
    if (user.role === 'rep') return user.group_id === groupId;
    if (user.role === 'committee' || user.role === 'fellow') return repos.groups.isAssigned(groupId, user.id);
    return false; // warden: manifest only
  }

  async function details(itinerary) {
    const [legs, autoChecks] = await Promise.all([
      repos.itineraries.legs(itinerary.id),
      repos.itineraries.checks(itinerary.id),
    ]);
    return { itinerary, legs, auto_checks: autoChecks };
  }

  router.post('/groups/:gid/itineraries', requireUser, async (req, res) => {
    const groupId = parseId(req.params.gid);
    if (req.user.role !== 'rep') return denied(req, res);
    if (groupId === null || req.user.group_id !== groupId) return notFound(res);

    const { legs, errors } = validateItinerary(req.body);
    if (errors.length) {
      return res.status(422).json({ error: { code: 'validation', message: 'Please fix the highlighted fields.', fields: errors } });
    }
    const result = await repos.itineraries.submit({ groupId, userId: req.user.id, legs });
    if (result.conflict) {
      return res.status(409).json({
        error: { code: 'already_approved', message: 'Your itinerary is already approved, so it cannot be resubmitted.' },
      });
    }
    // Hand the check to the worker. If the queue is down, run it here instead (A3 3.5 fallback).
    const id = result.itinerary.id;
    const queued = await enqueue(QUEUES.itineraryCheck, { itineraryId: id });
    if (!queued) await runItineraryCheck(repos, id, now());
    res.status(201).json(await details((await repos.itineraries.findById(id)) ?? result.itinerary));
  });

  router.get('/groups/:gid/itineraries', requireUser, async (req, res) => {
    const groupId = parseId(req.params.gid);
    if (req.user.role === 'warden') return denied(req, res);
    if (groupId === null || !(await canRead(req.user, groupId))) return notFound(res);
    res.json({ items: await repos.itineraries.listForGroup(groupId) });
  });

  async function loadReadable(req, res) {
    if (req.user.role === 'warden') {
      await denied(req, res);
      return null;
    }
    const id = parseId(req.params.id);
    const itinerary = id === null ? null : await repos.itineraries.findById(id);
    if (!itinerary || !(await canRead(req.user, itinerary.group_id))) {
      notFound(res);
      return null;
    }
    return itinerary;
  }

  router.get('/itineraries/:id', requireUser, async (req, res) => {
    const itinerary = await loadReadable(req, res);
    if (itinerary) res.json(await details(itinerary));
  });

  router.get('/itineraries/:id/auto-checks', requireUser, async (req, res) => {
    const itinerary = await loadReadable(req, res);
    if (itinerary) res.json(await repos.itineraries.checks(itinerary.id));
  });

  return router;
}
