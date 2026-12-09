// FILE: server/src/controllers/tracking.js  (feature: live tracking - check-ins, delays, map)
// Who: reps post for their own group; committee (assigned groups) and head (all) read the map.
// DB tables: checkins (location points, also geotag photos), delay_reports, groups, group_assignments.
// Client: client/src/pages/committee/TrackingMap.jsx (map) and the rep's Home page check-in/delay forms.
// Delays are also read by the Excel manifest (c9-manifest) and the group pages (controllers/groups.js).

// S1.1  Rep posts a check-in (location + time) or a delay in minutes.
// S1.2  Committee sees assigned groups on a map (GET /tracking); delays over 30 minutes are highlighted.
//
// Mounted in app.js:  app.use('/api/v1', trackingRouter)
import express from 'express';
import { pool } from '../db/index.js';
import { requireRole } from '../middleware/accessControl.js';

const db = { query: (text, params) => pool.query(text, params) };

class HttpError extends Error {
  constructor(status, code, message, details) { super(message); Object.assign(this, { status, code, details }); }
}
const notFound = () => new HttpError(404, 'not_found', 'Group not found');
const invalid = (errors) => new HttpError(422, 'validation_error', 'Validation failed', errors);
const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) {
    if (!(err instanceof HttpError)) return next(err);
    res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
  }
};

const KINDS = ['Departure', 'Connection', 'Arrival', 'Scheduled'];
const DELAY_HIGHLIGHT_MINUTES = 30;
const FUTURE_TOLERANCE_MS = 5 * 60 * 1000;

// Reps may only post for their own group (404 otherwise).
async function assertOwnGroup(user, gid) {
  const own = /^\d+$/.test(gid) && String(user.groupId) === gid;
  if (!own || !(await db.query('SELECT 1 FROM groups WHERE id = $1', [gid])).rowCount) throw notFound();
}

// Latitude/longitude in range, a known kind, a time that is not in the future (5 min tolerance).
function validateCheckin(body) {
  const errors = {};
  const num = (v, lo, hi) => (v === '' || v == null || !Number.isFinite(Number(v)) || Number(v) < lo || Number(v) > hi ? null : Number(v));
  const lat = num(body.lat, -90, 90), lon = num(body.lon, -180, 180);
  if (lat === null) errors.lat = 'Latitude must be between -90 and 90';
  if (lon === null) errors.lon = 'Longitude must be between -180 and 180';
  if (!KINDS.includes(body.kind)) errors.kind = `Kind must be one of ${KINDS.join(', ')}`;
  const takenAt = body.taken_at ? new Date(body.taken_at) : new Date();
  if (Number.isNaN(takenAt.getTime())) errors.taken_at = 'Time is not valid';
  else if (takenAt.getTime() > Date.now() + FUTURE_TOLERANCE_MS) errors.taken_at = 'Time cannot be in the future';
  if (Object.keys(errors).length) throw invalid(errors);
  const label = typeof body.place_label === 'string' ? body.place_label.trim().slice(0, 200) : '';
  return { kind: body.kind, lat, lon, label: label || null, takenAt: takenAt.toISOString() };
}

function validateDelay(body) {
  const minutes = Number(body.minutes);
  if (body.minutes === '' || body.minutes == null || !Number.isInteger(minutes) || minutes < 0 || minutes > 1440) {
    throw invalid({ minutes: 'Delay must be a whole number of minutes from 0 to 1440' });
  }
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : '';
  return { minutes, note: note || null };
}

const router = express.Router();

// POST /groups/:gid/checkins - save one location point.
router.post('/groups/:gid/checkins', requireRole('rep'), wrap(async (req, res) => {
  const c = validateCheckin(req.body || {});
  await assertOwnGroup(req.user, req.params.gid);
  const { rows } = await db.query(
    `INSERT INTO checkins (group_id, kind, latitude, longitude, place_label, taken_at, posted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, group_id, kind, latitude::float8 AS latitude, longitude::float8 AS longitude, place_label, taken_at, created_at`,
    [req.params.gid, c.kind, c.lat, c.lon, c.label, c.takenAt, req.user.id]);
  res.status(201).json(rows[0]);
}));

// POST /groups/:gid/delays - save a reported delay in minutes.
router.post('/groups/:gid/delays', requireRole('rep'), wrap(async (req, res) => {
  const d = validateDelay(req.body || {});
  await assertOwnGroup(req.user, req.params.gid);
  const { rows } = await db.query(
    `INSERT INTO delay_reports (group_id, minutes, note, posted_by) VALUES ($1, $2, $3, $4)
     RETURNING id, group_id, minutes, note, created_at`,
    [req.params.gid, d.minutes, d.note, req.user.id]);
  res.status(201).json(rows[0]);
}));

// GET /tracking - for each visible group: latest check-in and latest delay (LATERAL = "latest row per group").
// Delays over 30 minutes are flagged as highlighted for the map.
router.get('/tracking', requireRole('committee', 'head'), wrap(async (req, res) => {
  const { rows } = await db.query(
    `SELECT g.id AS group_id, g.code, g.title,
            c.kind, c.latitude::float8 AS latitude, c.longitude::float8 AS longitude, c.place_label, c.taken_at,
            d.minutes AS delay_minutes, d.created_at AS delay_reported_at
       FROM groups g
       LEFT JOIN LATERAL (SELECT * FROM checkins WHERE group_id = g.id ORDER BY taken_at DESC, id DESC LIMIT 1) c ON true
       LEFT JOIN LATERAL (SELECT * FROM delay_reports WHERE group_id = g.id ORDER BY created_at DESC, id DESC LIMIT 1) d ON true
      WHERE ($1::boolean OR g.id IN (SELECT group_id FROM group_assignments WHERE user_id = $2))
      ORDER BY g.code`,
    [req.user.role === 'head', req.user.id]);
  res.json(rows.map((r) => ({
    group: { id: r.group_id, code: r.code, title: r.title },
    last_checkin: r.taken_at ? { kind: r.kind, latitude: r.latitude, longitude: r.longitude, taken_at: r.taken_at } : null,
    place_label: r.place_label,
    delay_minutes: r.delay_minutes ?? 0,
    delay_reported_at: r.delay_reported_at,
    highlighted: (r.delay_minutes ?? 0) > DELAY_HIGHLIGHT_MINUTES,
  })));
}));

export { router as trackingRouter };
