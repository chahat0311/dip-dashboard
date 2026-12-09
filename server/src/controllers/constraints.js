// FILE: server/src/controllers/constraints.js  (feature: travel constraints / restricted places)
// Client: client/src/pages/PlacesPage.jsx (list, add, edit, withdraw, history) via client/src/api/groups.js.
// DB tables: constraints, constraint_change_log (history of every change), admin_action_log,
//            constraint_impacts + constraint_notifications (read for the impacts list).
// Every create / edit / withdraw runs in one transaction and calls services/constraintImpact.js
// recheckConstraint, which re-runs the itinerary auto-check and notifies affected groups.
// Routes (under /api/v1/constraints):
//   GET    /                 list (reps see only active ones, without staff ids)
//   POST   /                 committee/head add
//   PATCH  /:id              committee/head edit
//   POST   /:id/withdraw     committee/head withdraw
//   GET    /:id/log          change history
//   GET    /:id/impacts      itineraries this constraint affects
//   GET    /notifications    my constraint notices

// S6.1  Committee adds, edits and withdraws travel constraints; the auto-check uses them; every change is logged.
//
// Mounted in app.js:  app.use('/api/v1/constraints', constraintsRouter)
// The S4.2 auto-check reads the same constraints table; runConstraintCheck is kept for reuse.
import express from 'express';
import { pool, withTransaction } from '../db/index.js';
import { requireRole } from '../middleware/accessControl.js';
import { lockGroups, recheckConstraint } from '../services/constraintImpact.js';   // S6.2

// Small wrapper so the handlers use one object for plain queries and transactions.
const db = { query: (text, params) => pool.query(text, params), withTransaction };

// Local error type: `wrap` turns it into a JSON response; any other error goes to app.js's handler.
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

// Older standalone conflict check (kept for reuse through runConstraintCheck). The live auto-check
// is autoCheck.js rule 5.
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

// Validate a constraint form: state and reason required, real YYYY-MM-DD dates, end not before start.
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

// Write the change to constraint_change_log (shown as history) and to the general admin_action_log.
async function logChange(conn, { id, action, userId, changes = {}, note = null }) {
  const { rows: [log] } = await conn.query(
    `INSERT INTO constraint_change_log (constraint_id, action, changed_by, changes, note) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [id, action, userId, JSON.stringify(changes), note]);
  await conn.query(
    `INSERT INTO admin_action_log (actor_id, action, target_type, target_id, detail) VALUES ($1, $2, 'constraint', $3, $4)`,
    [userId, `constraint.${action}`, String(id), JSON.stringify(action === 'withdrawn' ? { note } : changes)]);
  return log.id;
}

const router = express.Router();
const canEdit = requireRole('committee', 'head');

// Any non-numeric :id is a 404 straight away.
router.param('id', (req, res, next, id) => (/^\d+$/.test(id) ? next() : res.status(404).json({ error: 'not_found', message: 'Constraint not found' })));

router.get('/', requireRole('rep', 'committee', 'head'), wrap(async (req, res) => {
  const isRep = req.user.role === 'rep';
  const where = isRep || req.query.active === 'true' ? `WHERE status = 'active'` : '';
  const { rows } = await db.query(`SELECT ${COLS} FROM constraints ${where} ORDER BY start_date, id`);
  // eslint-disable-next-line no-unused-vars -- set_by and withdrawn_by are intentionally omitted for reps
  res.json(isRep ? rows.map(({ set_by, withdrawn_by, ...rest }) => rest) : rows);
}));

// Add a constraint, log it, then re-check every live itinerary against it.
router.post('/', canEdit, wrap(async (req, res) => {
  const c = clean(req.body || {});
  const row = await db.withTransaction(async (tx) => {
    await lockGroups(tx);   // S6.2: same lock order as itinerary submission
    const { rows } = await tx.query(
      `INSERT INTO constraints (state, city, start_date, end_date, reason, set_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLS}`,
      [c.state, c.city, c.start_date, c.end_date, c.reason, req.user.id]);
    const changeId = await logChange(tx, { id: rows[0].id, action: 'created', userId: req.user.id, changes: c });
    await recheckConstraint(tx, { before: null, after: rows[0], changeId });   // S6.2
    return rows[0];
  });
  res.status(201).json(row);
}));

// Edit: merge the allowed fields into the current row, record only the fields that changed
// as { field: [old, new] }, then re-check itineraries.
router.patch('/:id', canEdit, wrap(async (req, res) => {
  const body = req.body || {};
  const row = await db.withTransaction(async (tx) => {
    await lockGroups(tx);   // S6.2
    const current = await getConstraint(tx, req.params.id, { lock: true });
    if (current.status === 'withdrawn') throw conflict('A withdrawn constraint cannot be edited');
    const merged = clean({ ...current, ...Object.fromEntries(EDITABLE.filter((f) => f in body).map((f) => [f, body[f]])) });
    const changes = Object.fromEntries(EDITABLE.filter((f) => merged[f] !== current[f]).map((f) => [f, [current[f], merged[f]]]));
    if (!Object.keys(changes).length) return current;
    const { rows } = await tx.query(
      `UPDATE constraints SET state = $2, city = $3, start_date = $4, end_date = $5, reason = $6, updated_at = now()
       WHERE id = $1 RETURNING ${COLS}`,
      [current.id, merged.state, merged.city, merged.start_date, merged.end_date, merged.reason]);
    const changeId = await logChange(tx, { id: current.id, action: 'edited', userId: req.user.id, changes });
    await recheckConstraint(tx, { before: current, after: rows[0], changeId });   // S6.2
    return rows[0];
  });
  res.json(row);
}));

// Withdraw (soft delete): status becomes 'withdrawn'; itineraries it blocked are cleared by the re-check.
router.post('/:id/withdraw', canEdit, wrap(async (req, res) => {
  const note = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) || null : null;
  const row = await db.withTransaction(async (tx) => {
    await lockGroups(tx);   // S6.2
    const current = await getConstraint(tx, req.params.id, { lock: true });
    if (current.status === 'withdrawn') throw conflict('This constraint is already withdrawn');
    const { rows } = await tx.query(
      `UPDATE constraints SET status = 'withdrawn', withdrawn_at = now(), withdrawn_by = $2, updated_at = now()
       WHERE id = $1 RETURNING ${COLS}`, [current.id, req.user.id]);
    const changeId = await logChange(tx, { id: current.id, action: 'withdrawn', userId: req.user.id, note });
    await recheckConstraint(tx, { before: current, after: rows[0], changeId });   // S6.2
    return rows[0];
  });
  res.json(row);
}));

router.get('/:id/log', requireRole('committee', 'head'), wrap(async (req, res) => {
  await getConstraint(db, req.params.id);
  const { rows } = await db.query(
    `SELECT l.id, l.constraint_id, l.action, l.changed_by, u.name AS changed_by_name, l.changes, l.note, l.created_at
     FROM constraint_change_log l LEFT JOIN users u ON u.id = l.changed_by
     WHERE l.constraint_id = $1 ORDER BY l.created_at, l.id`, [req.params.id]);
  res.json(rows);
}));

// ---------- S6.2: read what a change affected ----------
// Refusals are logged once by S7.2's auditDenials (no extra access_log insert here).

// Itineraries a constraint affects (active or cleared). Head: all groups; committee: assigned groups.
router.get('/:id/impacts', requireRole('committee', 'head'), wrap(async (req, res) => {
  await getConstraint(db, req.params.id);
  const { rows } = await db.query(
    `SELECT ci.*, i.group_id, g.code AS group_code, i.status,
            (SELECT max(n.created_at) FROM constraint_notifications n
               JOIN constraint_change_log cl ON cl.id = n.change_id
              WHERE cl.constraint_id = ci.constraint_id AND n.itinerary_id = ci.itinerary_id) AS notified_at
       FROM constraint_impacts ci JOIN itineraries i ON i.id = ci.itinerary_id JOIN groups g ON g.id = i.group_id
      WHERE ci.constraint_id = $1 AND i.status IN ('Pending review', 'Approved')
        AND ($2::boolean OR EXISTS (SELECT 1 FROM group_assignments a WHERE a.group_id = i.group_id AND a.user_id = $3))
      ORDER BY i.id`,
    [req.params.id, req.user.role === 'head', req.user.id]);
  res.json(rows);
}));

// The signed-in user's constraint notices, newest first. (Lives here until a general N1 inbox exists.)
router.get('/notifications', requireRole('rep', 'committee', 'head'), wrap(async (req, res) => {
  const { rows } = await db.query(
    'SELECT id, itinerary_id, message, created_at FROM constraint_notifications WHERE user_id = $1 ORDER BY id DESC',
    [req.user.id]);
  res.json(rows);
}));

export { router as constraintsRouter, runConstraintCheck };
