// FILE: server/src/itineraryController.js  (feature: group itineraries - travel legs + stays)
// Who uses it: the rep's Itinerary page (client/src/ItineraryPage.jsx) submits and reads;
//              committee/head read it from the group pages and the review queue.
// DB tables read/written: itineraries (one row per version), itinerary_legs, itinerary_stays,
//              auto_check_results, tickets (moved to the new version when a leg is unchanged),
//              group_assignments (committee scope), constraints (active travel restrictions).
// Background job: queue "itinerary-check" (jobs/boss.js) -> runItineraryCheck -> autoCheck.js rules.
// Data flow for a submission:
//   validate body -> refuse if locked and not only additions -> save new version (status 'Pending review',
//   auto_check_status 'Running') -> enqueue check -> worker stores results -> status 'Passed' / 'Failed'.

// S4.1: rep fills in the itinerary form (travel legs and where they stay) and submits it; status becomes Pending review.
// S4.2: the auto-check (autoCheck.js) runs on every submission and its results are stored.
// W1: it runs on the background worker; the page shows "Checking…" until it is done.
// Once the check has passed the itinerary is locked: the rep may only add legs or stays at the end (a new version),
// or ask the committee to edit it (editRequests.js). If the check fails, the rep can edit it straight away.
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

// `text` trims strings, maps missing values to '' and anything non-string to null (= invalid).
// `dateTime` accepts only ISO strings with a time zone and returns a Date, or null.
const text = (v) => (v === undefined || v === null ? '' : typeof v === 'string' ? v.trim() : null);
function dateTime(v) {
  if (typeof v !== 'string' || !ISO_WITH_ZONE.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (v) => typeof v === 'string' && ISO_DAY.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
const isLink = (v) => /^https?:\/\/\S+$/i.test(v) && v.length <= 500;
const MAX_STAYS = 20;

// Where the group stays: hotel / hostel name, place, optional address and map link, check-in and check-out days.
export function validateStays(raw) {
  const errors = [];
  if (raw === undefined || raw === null) return { stays: [], errors };
  if (!Array.isArray(raw) || raw.length > MAX_STAYS) {
    return { stays: [], errors: [{ stay: null, field: 'stays', message: `Add at most ${MAX_STAYS} stays.` }] };
  }
  // Check each stay row; errors carry the stay number so the form can highlight the right field.
  const stays = raw.map((r, i) => {
    const seq = i + 1;
    const add = (field, message) => errors.push({ stay: seq, field, message });
    const stay = {};
    for (const [f, label, max] of [['name', 'Name', 120], ['state', 'State', MAX_TEXT], ['city', 'City', MAX_TEXT]]) {
      const v = text(r?.[f]);
      if (!v) add(f, `${label} is required.`);
      else if (v.length > max) add(f, `${label} is too long.`);
      stay[f] = v || '';
    }
    const address = text(r?.address);
    if (address && address.length > 300) add('address', 'Address is too long.');
    stay.address = address || null;
    const link = text(r?.location_link);
    if (link && !isLink(link)) add('location_link', 'Location link must start with http:// or https://');
    stay.location_link = link || null;
    for (const [f, label] of [['check_in', 'Check-in'], ['check_out', 'Check-out']]) {
      if (!isDay(r?.[f])) add(f, `${label} date is required.`);
      stay[f] = isDay(r?.[f]) ? r[f] : null;
    }
    return stay;
  });
  return { stays, errors };
}

// Validate the rep's submitted form: { legs: [...], stays: [...] }.
// Returns cleaned legs/stays plus a list of { leg, field, message } errors (empty list = OK).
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
    // Required place fields.
    for (const f of ['from_state', 'from_city', 'to_state', 'to_city']) {
      const v = text(r[f]);
      if (v === null || v === '') add(seq, f, `${LABELS[f]} is required.`);
      else if (v.length > MAX_TEXT) add(seq, f, `${LABELS[f]} is too long.`);
      leg[f] = v || '';
    }
    // Optional station names.
    for (const f of ['from_station', 'to_station']) {
      const v = text(r[f]);
      if (v === null) add(seq, f, `${LABELS[f]} must be text.`);
      else if (v.length > MAX_TEXT) add(seq, f, `${LABELS[f]} is too long.`);
      leg[f] = v || null;
    }
    leg.mode = MODES.includes(r.mode) ? r.mode : null;
    if (!leg.mode) add(seq, 'mode', `Mode must be one of: ${MODES.join(', ')}.`);

    // Train legs need a 4-5 digit train number (used later by ticket matching and tracking).
    const train = text(r.train_no);
    if (train === null) add(seq, 'train_no', 'Train number must be text.');
    leg.train_no = train || null;
    if (leg.mode === 'train') {
      if (!leg.train_no) add(seq, 'train_no', 'Train number is required for a train leg.');
      else if (!/^\d{4,5}$/.test(leg.train_no)) add(seq, 'train_no', 'Train number should be 4 or 5 digits, e.g. 12991.');
    }

    // Times: both required, arrival after departure. Stored as UTC ISO strings.
    const depart = dateTime(r.depart_at);
    const arrive = dateTime(r.arrive_at);
    if (!depart) add(seq, 'depart_at', 'Departure date and time are required.');
    if (!arrive) add(seq, 'arrive_at', 'Arrival date and time are required.');
    if (depart && arrive && arrive <= depart) add(seq, 'arrive_at', 'Arrival must be after departure.');
    leg.depart_at = depart ? depart.toISOString() : null;
    leg.arrive_at = arrive ? arrive.toISOString() : null;
    return leg;
  });
  const { stays, errors: stayErrors } = validateStays(body?.stays);
  return { legs, stays, errors: [...errors, ...stayErrors] };
}

// ---------- Locked itineraries: only additions ----------
// After the auto-check passes, a new version must keep every existing leg and stay as it is and add to the end.

const LEG_KEYS = ['from_state', 'from_city', 'from_station', 'to_state', 'to_city', 'to_station', 'mode', 'train_no'];
const STAY_KEYS = ['name', 'state', 'city', 'address', 'location_link'];
const time = (v) => (v ? new Date(v).getTime() : null);
const day = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

// Two legs/stays are "the same" when every stored field matches (used for the lock rule and to keep tickets).
export const sameLeg = (a, b) => LEG_KEYS.every((k) => (a[k] || null) === (b[k] || null))
  && time(a.depart_at) === time(b.depart_at) && time(a.arrive_at) === time(b.arrive_at);
const sameStay = (a, b) => STAY_KEYS.every((k) => (a[k] || null) === (b[k] || null))
  && day(a.check_in) === day(b.check_in) && day(a.check_out) === day(b.check_out);

// Locked = approved, or waiting for review with a passed auto-check.
export function isLocked(itinerary) {
  return Boolean(itinerary) && (itinerary.status === 'Approved'
    || (itinerary.status === 'Pending review' && itinerary.auto_check_status === 'Passed'));
}

/** null if the new version only adds legs/stays at the end of the locked one; otherwise a message. */
export function onlyAdditions(old, next) {
  const keeps = (a, b, same) => a.length <= b.length && a.every((x, i) => same(x, b[i]));
  if (!keeps(old.legs, next.legs, sameLeg) || !keeps(old.stays, next.stays, sameStay)) {
    return 'Your itinerary is locked. You can add legs or stays at the end, or ask the committee to let you edit it.';
  }
  if (next.legs.length === old.legs.length && next.stays.length === old.stays.length) return 'Nothing new was added.';
  return null;
}

// ---------- Database queries ----------

const ITINERARY_COLUMNS = 'id, group_id, version, status, auto_check_status, submitted_at, approved_at';

// All SQL for itineraries. app.js merges these with the auth repos; tests replace them with fakes.
export function createItineraryRepos(pool) {
  return {
    groups: {
      // Is this committee member assigned to the group? (group_assignments)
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
      // Every version for a group, newest first.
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
          `SELECT id, seq, from_state, from_city, from_station, to_state, to_city, to_station,
                  mode, train_no, depart_at, arrive_at
             FROM itinerary_legs WHERE itinerary_id = $1 ORDER BY seq`,
          [itineraryId],
        );
        return rows;
      },
      async stays(itineraryId) {
        const { rows } = await pool.query(
          `SELECT seq, name, state, city, address, location_link, check_in::text AS check_in, check_out::text AS check_out
             FROM itinerary_stays WHERE itinerary_id = $1 ORDER BY seq`,
          [itineraryId],
        );
        return rows;
      },
      // Auto-check results, failed ones first.
      async checks(itineraryId) {
        const { rows } = await pool.query(
          `SELECT rule, field, leg_seq, passed, reason, checked_at
             FROM auto_check_results WHERE itinerary_id = $1 ORDER BY passed, leg_seq NULLS FIRST, id`,
          [itineraryId],
        );
        return rows;
      },
      // One transaction: supersede the live version, insert the new one with its legs and stays,
      // and move tickets of unchanged legs across. The auto-check result comes later (saveChecks),
      // so it starts as 'Running'.
      async submit({ groupId, userId, legs, stays = [] }) {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          // Lock the group so two submissions at once cannot take the same version number.
          await client.query('SELECT id FROM groups WHERE id = $1 FOR UPDATE', [groupId]);
          // Find the current (non-superseded) version and its legs, then mark it Superseded.
          const { rows: [live] } = await client.query(
            `SELECT id, status FROM itineraries WHERE group_id = $1 AND status <> 'Superseded'`, [groupId],
          );
          const { rows: oldLegs } = live
            ? await client.query('SELECT * FROM itinerary_legs WHERE itinerary_id = $1', [live.id])
            : { rows: [] };
          if (live) {
            await client.query(
              `UPDATE itineraries SET status = 'Superseded', approved_by = NULL, approved_at = NULL WHERE id = $1`, [live.id]);
          }

          // New version = highest version + 1.
          const { rows: [itinerary] } = await client.query(
            `INSERT INTO itineraries (group_id, version, status, auto_check_status, submitted_by)
             VALUES ($1, (SELECT COALESCE(MAX(version), 0) + 1 FROM itineraries WHERE group_id = $1),
                     'Pending review', 'Running', $2)
             RETURNING ${ITINERARY_COLUMNS}`,
            [groupId, userId],
          );
          for (const [i, leg] of legs.entries()) {
            const { rows: [added] } = await client.query(
              `INSERT INTO itinerary_legs (itinerary_id, seq, from_state, from_city, from_station,
                 to_state, to_city, to_station, mode, train_no, depart_at, arrive_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
              [itinerary.id, i + 1, leg.from_state, leg.from_city, leg.from_station, leg.to_state,
                leg.to_city, leg.to_station, leg.mode, leg.train_no, leg.depart_at, leg.arrive_at],
            );
            // A ticket already uploaded for an unchanged leg stays with it.
            const same = oldLegs.find((o) => sameLeg(o, leg));
            if (same) {
              await client.query('UPDATE tickets SET itinerary_id = $1, leg_id = $2 WHERE leg_id = $3', [itinerary.id, added.id, same.id]);
            }
          }
          for (const [i, st] of stays.entries()) {
            await client.query(
              `INSERT INTO itinerary_stays (itinerary_id, seq, name, state, city, address, location_link, check_in, check_out)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
              [itinerary.id, i + 1, st.name, st.state, st.city, st.address, st.location_link, st.check_in, st.check_out],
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
      // Overall status: Passed only when every rule passed. Individual results go to auto_check_results.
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

// Runs the auto-check rules on a saved itinerary and stores the result.
export async function runItineraryCheck(repos, itineraryId, now = new Date()) {
  const legs = await repos.itineraries.legs(itineraryId);
  const stays = await repos.itineraries.stays(itineraryId);
  const constraints = await repos.constraints.listActive();
  await repos.itineraries.saveChecks(itineraryId, autoCheck(legs, { constraints, now, stays }));
}

// Called by the worker process (worker.js).
// Subscribe to the itinerary-check queue; each job carries { itineraryId }.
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

  // Wrong role: log it to access_log and answer 403.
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
    if (user.role === 'committee') return repos.groups.isAssigned(groupId, user.id);
    return false;
  }

  // Response shape used by the client: { itinerary, legs, stays, auto_checks }.
  async function details(itinerary) {
    const [legs, stays, autoChecks] = await Promise.all([
      repos.itineraries.legs(itinerary.id),
      repos.itineraries.stays(itinerary.id),
      repos.itineraries.checks(itinerary.id),
    ]);
    return { itinerary, legs, stays, auto_checks: autoChecks };
  }

  // POST /api/v1/groups/:gid/itineraries - rep submits a new version for their own group.
  router.post('/groups/:gid/itineraries', requireUser, async (req, res) => {
    const groupId = parseId(req.params.gid);
    if (req.user.role !== 'rep') return denied(req, res);
    if (groupId === null || req.user.group_id !== groupId) return notFound(res);

    const { legs, stays, errors } = validateItinerary(req.body);
    if (errors.length) {
      return res.status(422).json({ error: { code: 'validation', message: 'Please fix the highlighted fields.', fields: errors } });
    }
    // If the current version is locked, the new one may only append legs/stays (409 otherwise).
    const live = (await repos.itineraries.listForGroup(groupId)).find((i) => i.status !== 'Superseded');
    if (isLocked(live)) {
      const old = { legs: await repos.itineraries.legs(live.id), stays: await repos.itineraries.stays(live.id) };
      const problem = onlyAdditions(old, { legs, stays });
      if (problem) return res.status(409).json({ error: { code: 'locked', message: problem } });
    }
    const result = await repos.itineraries.submit({ groupId, userId: req.user.id, legs, stays });
    // Hand the check to the worker. If the queue is down, run it here instead (A3 3.5 fallback).
    const id = result.itinerary.id;
    const queued = await enqueue(QUEUES.itineraryCheck, { itineraryId: id });
    if (!queued) await runItineraryCheck(repos, id, now());
    res.status(201).json(await details((await repos.itineraries.findById(id)) ?? result.itinerary));
  });

  // GET /api/v1/groups/:gid/itineraries - list versions (404 when outside the caller's scope).
  router.get('/groups/:gid/itineraries', requireUser, async (req, res) => {
    const groupId = parseId(req.params.gid);
    if (groupId === null || !(await canRead(req.user, groupId))) return notFound(res);
    res.json({ items: await repos.itineraries.listForGroup(groupId) });
  });

  // Load an itinerary by :id and check scope; sends 404 itself and returns null when not allowed.
  async function loadReadable(req, res) {
    const id = parseId(req.params.id);
    const itinerary = id === null ? null : await repos.itineraries.findById(id);
    if (!itinerary || !(await canRead(req.user, itinerary.group_id))) {
      notFound(res);
      return null;
    }
    return itinerary;
  }

  // GET /api/v1/itineraries/:id - full itinerary with legs, stays and checks.
  router.get('/itineraries/:id', requireUser, async (req, res) => {
    const itinerary = await loadReadable(req, res);
    if (itinerary) res.json(await details(itinerary));
  });

  // GET /api/v1/itineraries/:id/auto-checks - only the check results.
  router.get('/itineraries/:id/auto-checks', requireUser, async (req, res) => {
    const itinerary = await loadReadable(req, res);
    if (itinerary) res.json(await repos.itineraries.checks(itinerary.id));
  });

  return router;
}
