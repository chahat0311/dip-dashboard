// S6.1  Committee adds, edits and withdraws travel constraints; the auto-check uses them; every change is logged.
//
// Mounted in app.js:  app.use('/api/v1/constraints', constraintsRouter)
// The S4.2 auto-check reads the same constraints table; runConstraintCheck is kept for reuse.
import express from 'express';
import { pool, withTransaction } from '../db/index.js';
import { requireRole } from '../middleware/accessControl.js';

const db = { query: (text, params) => pool.query(text, params), withTransaction };

class HttpError extends Error {
  constructor(status, code, message, details) { super(message); Object.assign(this, { status, code, details }); }
}
const notFound = () => new HttpError(404, 'not_found', 'Constraint not found');
const conflict = (message) => new HttpError(409, 'conflict', message);
const invalid = (errors) => new HttpError(422, 'validation_error', 'Validation failed', errors);
const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res); } catch (err) {
    if (!(err instanceof HttpError)) return next(err);
    res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
  }
};

const LEG = { fromState: 'from_state', fromCity: 'from_city', departsAt: 'depart_at',
              toState: 'to_state', toCity: 'to_city', arrivesAt: 'arrive_at' };
const norm = (s) => (s == null ? '' : String(s)).trim().toLowerCase();

function istDay(value) {
  if (value == null) return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function endConflicts(end, c) {
  if (norm(end.state) !== norm(c.state)) return false;
  if (c.city && norm(end.city) !== norm(c.city)) return false;
  return Boolean(end.day) && end.day >= c.start_date && end.day <= c.end_date;
}

function findConflicts(legs, constraints) {
  const failures = [];
  legs.forEach((leg, i) => {
    const ends = [
      { side: 'from', state: leg[LEG.fromState], city: leg[LEG.fromCity], day: istDay(leg[LEG.departsAt]) },
      { side: 'to', state: leg[LEG.toState], city: leg[LEG.toCity], day: istDay(leg[LEG.arrivesAt]) },
    ];
    for (const c of constraints.filter((x) => x.status === 'active')) {
      for (const end of ends.filter((e) => endConflicts(e, c))) {
        const where = c.city ? `${c.city}, ${c.state}` : c.state;
        failures.push({
          rule: 'active_constraint', field: `legs[${i}].${end.side}_state`, passed: false, constraint_id: c.id,
          reason: `Leg ${i + 1} ${end.side === 'from' ? 'departs from' : 'arrives in'} ${where} on ${end.day}, ` +
                  `which is restricted from ${c.start_date} to ${c.end_date}: ${c.reason}`,
        });
      }
    }
  });
  return failures;
}

async function runConstraintCheck(legs, conn = db) {
  const failures = findConflicts(legs, await activeConstraints(conn));
  return { passed: failures.length === 0, failures };
}

const EDITABLE = ['state', 'city', 'start_date', 'end_date', 'reason'];

function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const date = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === s;
}

function clean(input) {
  const errors = {};
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const state = text(input.state), city = text(input.city) || null, reason = text(input.reason);
  if (!state) errors.state = 'State is required';
  else if (state.length > 100) errors.state = 'State must be 100 characters or fewer';
  if (city && city.length > 100) errors.city = 'City must be 100 characters or fewer';
  if (!reason) errors.reason = 'Reason is required';
  else if (reason.length > 500) errors.reason = 'Reason must be 500 characters or fewer';
  if (!isRealDate(input.start_date)) errors.start_date = 'Start date must be a real date (YYYY-MM-DD)';
  if (!isRealDate(input.end_date)) errors.end_date = 'End date must be a real date (YYYY-MM-DD)';
  if (!errors.start_date && !errors.end_date && input.end_date < input.start_date) {
    errors.end_date = 'End date cannot be before the start date';
  }
  if (Object.keys(errors).length) throw invalid(errors);
  return { state, city, start_date: input.start_date, end_date: input.end_date, reason };
}

const COLS = `id, state, city, start_date::text AS start_date, end_date::text AS end_date,
              reason, status, set_by, created_at, updated_at, withdrawn_at, withdrawn_by`;

async function activeConstraints(conn) {
  return (await conn.query(`SELECT ${COLS} FROM constraints WHERE status = 'active' ORDER BY start_date, id`)).rows;
}

async function getConstraint(conn, id, { lock = false } = {}) {
  const { rows } = await conn.query(`SELECT ${COLS} FROM constraints WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw notFound();
  return rows[0];
}

async function logChange(conn, { id, action, userId, changes = {}, note = null }) {
  await conn.query(
    `INSERT INTO constraint_change_log (constraint_id, action, changed_by, changes, note) VALUES ($1, $2, $3, $4, $5)`,
    [id, action, userId, JSON.stringify(changes), note]);
  await conn.query(
    `INSERT INTO admin_action_log (actor_id, action, target_type, target_id, detail) VALUES ($1, $2, 'constraint', $3, $4)`,
    [userId, `constraint.${action}`, String(id), JSON.stringify(action === 'withdrawn' ? { note } : changes)]);
}

const router = express.Router();
const canEdit = requireRole('committee', 'head');

router.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : res.status(404).json({ error: 'not_found', message: 'Constraint not found' })));

router.get('/', requireRole('rep', 'committee', 'fellow', 'head'), wrap(async (req, res) => {
  const isRep = req.user.role === 'rep';
  const where = isRep || req.query.active === 'true' ? `WHERE status = 'active'` : '';
  const { rows } = await db.query(`SELECT ${COLS} FROM constraints ${where} ORDER BY start_date, id`);
  // eslint-disable-next-line no-unused-vars -- set_by and withdrawn_by are intentionally omitted for reps
  res.json(isRep ? rows.map(({ set_by, withdrawn_by, ...rest }) => rest) : rows);
}));

router.post('/', canEdit, wrap(async (req, res) => {
  const c = clean(req.body || {});
  const row = await db.withTransaction(async (tx) => {
    const { rows } = await tx.query(
      `INSERT INTO constraints (state, city, start_date, end_date, reason, set_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLS}`,
      [c.state, c.city, c.start_date, c.end_date, c.reason, req.user.id]);
    await logChange(tx, { id: rows[0].id, action: 'created', userId: req.user.id, changes: c });
    return rows[0];
  });
  res.status(201).json(row);
}));

router.patch('/:id', canEdit, wrap(async (req, res) => {
  const body = req.body || {};
  const row = await db.withTransaction(async (tx) => {
    const current = await getConstraint(tx, req.params.id, { lock: true });
    if (current.status === 'withdrawn') throw conflict('A withdrawn constraint cannot be edited');
    const merged = clean({ ...current, ...Object.fromEntries(EDITABLE.filter((f) => f in body).map((f) => [f, body[f]])) });
    const changes = Object.fromEntries(EDITABLE.filter((f) => merged[f] !== current[f]).map((f) => [f, [current[f], merged[f]]]));
    if (!Object.keys(changes).length) return current;
    const { rows } = await tx.query(
      `UPDATE constraints SET state = $2, city = $3, start_date = $4, end_date = $5, reason = $6, updated_at = now()
       WHERE id = $1 RETURNING ${COLS}`,
      [current.id, merged.state, merged.city, merged.start_date, merged.end_date, merged.reason]);
    await logChange(tx, { id: current.id, action: 'edited', userId: req.user.id, changes });
    return rows[0];
  });
  res.json(row);
}));

router.post('/:id/withdraw', canEdit, wrap(async (req, res) => {
  const note = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) || null : null;
  const row = await db.withTransaction(async (tx) => {
    const current = await getConstraint(tx, req.params.id, { lock: true });
    if (current.status === 'withdrawn') throw conflict('This constraint is already withdrawn');
    const { rows } = await tx.query(
      `UPDATE constraints SET status = 'withdrawn', withdrawn_at = now(), withdrawn_by = $2, updated_at = now()
       WHERE id = $1 RETURNING ${COLS}`, [current.id, req.user.id]);
    await logChange(tx, { id: current.id, action: 'withdrawn', userId: req.user.id, note });
    return rows[0];
  });
  res.json(row);
}));

router.get('/:id/log', requireRole('committee', 'fellow', 'head'), wrap(async (req, res) => {
  await getConstraint(db, req.params.id);
  const { rows } = await db.query(
    `SELECT id, constraint_id, action, changed_by, changes, note, created_at
     FROM constraint_change_log WHERE constraint_id = $1 ORDER BY created_at, id`, [req.params.id]);
  res.json(rows);
}));

export { router as constraintsRouter, runConstraintCheck };
