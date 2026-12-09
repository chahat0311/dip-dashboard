// FILE: server/src/controllers/dailyPlan.js  (feature: day-by-day plan of a group's trip)
// DB tables: group_plan_days (one row per day), group_plan_tasks (tasks of a day, in order).
// Client: client/src/components/itinerary/DailyPlan.jsx on the Itinerary page.

// Itinerary part 3: the group's day-by-day plan. The rep keeps it up to date; it is not checked or approved.
//   GET /api/v1/groups/:gid/daily-plan   the group's rep, its committee member, the head
//   PUT /api/v1/groups/:gid/daily-plan   the group's rep: replaces the whole plan { days: [{ date, title, tasks: [...] }] }
import express from 'express';
import { canAccessGroup, deny, requireRole } from '../middleware/accessControl.js';

export const TRANSPORT_MODES = ['walk', 'auto', 'bus', 'train', 'metro', 'cab', 'boat', 'flight', 'other'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
const LINK = /^https?:\/\/\S+$/i;
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Cleans the plan; returns { days } or { error } naming the first problem. */
// Validate the whole plan: dates unique and valid, max 60 days / 30 tasks per day,
// optional time HH:mm, https link and a known transport mode. Days are returned sorted by date.
export function cleanPlan(body) {
  const days = Array.isArray(body?.days) ? body.days : null;
  if (!days || days.length > 60) return { error: 'Send a list of at most 60 days.' };
  const seen = new Set();
  const out = [];
  for (const [i, d] of days.entries()) {
    const n = i + 1;
    if (!DAY.test(d?.date ?? '') || Number.isNaN(new Date(`${d.date}T00:00:00Z`).getTime())) return { error: `Day ${n}: choose a date.` };
    if (seen.has(d.date)) return { error: `Day ${n}: ${d.date} is already in the plan.` };
    seen.add(d.date);
    const tasks = Array.isArray(d.tasks) ? d.tasks : [];
    if (tasks.length > 30) return { error: `Day ${n}: at most 30 tasks a day.` };
    const clean = [];
    for (const [j, t] of tasks.entries()) {
      const title = str(t?.title, 200);
      if (!title) return { error: `Day ${n}, task ${j + 1}: say what the task is.` };
      const time = str(t.time, 5);
      if (time && !TIME.test(time)) return { error: `Day ${n}, task ${j + 1}: time should look like 09:30.` };
      const link = str(t.location_link, 500);
      if (link && !LINK.test(link)) return { error: `Day ${n}, task ${j + 1}: the location link must start with https://` };
      const mode = str(t.transport_mode, 20);
      if (mode && !TRANSPORT_MODES.includes(mode)) return { error: `Day ${n}, task ${j + 1}: unknown way of getting there.` };
      clean.push({ time, title, place: str(t.place, 200), location_link: link, transport_mode: mode });
    }
    out.push({ date: d.date, title: str(d.title, 120), tasks: clean });
  }
  return { days: out.sort((a, b) => (a.date < b.date ? -1 : 1)) };
}

// Read the plan back: one row per day with its tasks gathered into a JSON array by json_agg.
async function readPlan(db, groupId) {
  const { rows } = await db.query(
    `SELECT d.id, d.day_date::text AS date, d.title,
            COALESCE(json_agg(json_build_object('time', t.at_time, 'title', t.title, 'place', t.place,
              'location_link', t.location_link, 'transport_mode', t.transport_mode) ORDER BY t.seq)
              FILTER (WHERE t.id IS NOT NULL), '[]') AS tasks
       FROM group_plan_days d LEFT JOIN group_plan_tasks t ON t.day_id = d.id
      WHERE d.group_id = $1 GROUP BY d.id ORDER BY d.day_date`, [groupId]);
  return rows.map(({ id: _id, ...day }) => day);
}

export function createDailyPlanRouter(pool) {
  const router = express.Router();

  router.get('/groups/:gid/daily-plan', requireRole('rep', 'committee', 'head'), async (req, res) => {
    const gid = Number(req.params.gid);
    if (!Number.isInteger(gid) || !(await canAccessGroup(pool, req.user, gid))) return deny(res, 404, 'not_found', 'Group not found');
    res.json({ days: await readPlan(pool, gid) });
  });

  // Save = delete the old plan and insert the new one in a single transaction.
  router.put('/groups/:gid/daily-plan', requireRole('rep'), async (req, res) => {
    const gid = Number(req.params.gid);
    if (!Number.isInteger(gid) || !(await canAccessGroup(pool, req.user, gid))) return deny(res, 404, 'not_found', 'Group not found');
    const { days, error } = cleanPlan(req.body);
    if (error) return deny(res, 422, 'validation', error);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM group_plan_days WHERE group_id = $1', [gid]);
      for (const d of days) {
        const { rows: [day] } = await client.query(
          'INSERT INTO group_plan_days (group_id, day_date, title) VALUES ($1, $2, $3) RETURNING id', [gid, d.date, d.title]);
        for (const [i, t] of d.tasks.entries()) {
          await client.query(
            `INSERT INTO group_plan_tasks (day_id, seq, at_time, title, place, location_link, transport_mode)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`, [day.id, i + 1, t.time, t.title, t.place, t.location_link, t.transport_mode]);
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    res.json({ days: await readPlan(pool, gid) });
  });

  return router;
}
