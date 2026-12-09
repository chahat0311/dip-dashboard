// FILE: server/src/controllers/groups.js  (feature: Groups list, group detail page, home dashboard cards)
// Client: client/src/api/groups.js -> pages/groups/GroupsPage.jsx, GroupDetailPage.jsx, pages/HomePage.jsx.
// DB tables read: groups, themes, group_members, itineraries, itinerary_legs, itinerary_stays, tickets,
//                 checkins, delay_reports, itinerary_edit_requests, review_comments, users, group_assignments.

// Groups pages and home dashboard data.
//   GET /api/v1/groups      committee: assigned groups; head: all groups. One summary row per group.
//   GET /api/v1/groups/:id  one group in full (members, itinerary legs with ticket status, recent check-ins,
//                           the rep's open edit request and the latest committee comment).
//                           Staff who can see the group, or that group's own rep.
import express from 'express';
import { canAccessGroup, requireRole } from '../middleware/accessControl.js';

// Latest itinerary, ticket counts, last check-in and latest delay for each group.
const SUMMARY = `
  SELECT g.id, g.code, g.title, g.city, g.primary_state AS state, th.label AS theme,
         it.id AS itinerary_id, it.version AS itinerary_version, it.status AS itinerary_status,
         it.auto_check_status AS itinerary_check,
         (SELECT name FROM group_members m WHERE m.group_id = g.id AND m.is_rep LIMIT 1) AS rep_name,
         (SELECT count(*) FROM group_members m WHERE m.group_id = g.id)::int AS members,
         (SELECT count(*) FROM itinerary_legs l WHERE l.itinerary_id = it.id
            AND NOT EXISTS (SELECT 1 FROM tickets t WHERE t.leg_id = l.id))::int AS tickets_missing,
         (SELECT count(*) FROM tickets t WHERE t.itinerary_id = it.id AND t.review_status = 'unreviewed')::int AS tickets_awaiting,
         (SELECT count(*) FROM tickets t WHERE t.itinerary_id = it.id AND t.review_status = 'flagged')::int AS tickets_flagged,
         (SELECT count(*) FROM tickets t WHERE t.itinerary_id = it.id AND t.review_status = 'verified')::int AS tickets_verified,
         (SELECT count(*) FROM checkins p WHERE p.group_id = g.id AND p.photo_key IS NOT NULL
            AND (p.taken_at AT TIME ZONE 'Asia/Kolkata')::date = (now() AT TIME ZONE 'Asia/Kolkata')::date)::int AS geotags_today,
         c.place_label AS last_place, c.taken_at AS last_seen, COALESCE(d.minutes, 0) AS delay_minutes
    FROM groups g
    LEFT JOIN themes th ON th.id = g.theme_id
    LEFT JOIN LATERAL (SELECT * FROM itineraries WHERE group_id = g.id AND status <> 'Superseded'
                        ORDER BY version DESC LIMIT 1) it ON true
    LEFT JOIN LATERAL (SELECT * FROM checkins WHERE group_id = g.id ORDER BY taken_at DESC, id DESC LIMIT 1) c ON true
    LEFT JOIN LATERAL (SELECT * FROM delay_reports WHERE group_id = g.id ORDER BY created_at DESC, id DESC LIMIT 1) d ON true`;

const notFound = (res) => res.status(404).json({ error: { code: 'not_found', message: 'Group not found' } });

export function createGroupsRouter(pool) {
  const router = express.Router();

  // GET /groups - head gets every group ($1 = true); committee only groups assigned to them.
  router.get('/groups', requireRole('committee', 'head'), async (req, res) => {
    const { rows } = await pool.query(
      `${SUMMARY} WHERE ($1::boolean OR g.id IN (SELECT group_id FROM group_assignments WHERE user_id = $2))
       ORDER BY g.code`,
      [req.user.role === 'head', req.user.id]);
    res.json({ items: rows });
  });

  // GET /groups/:id - scope check first (404 when not allowed), then the summary row.
  router.get('/groups/:id', requireRole('committee', 'head', 'rep'), async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !(await canAccessGroup(pool, req.user, id))) return notFound(res);
    const { rows: [group] } = await pool.query(`${SUMMARY} WHERE g.id = $1`, [id]);
    if (!group) return notFound(res);

    // Load the detail sections in parallel: members, legs with ticket status, last 5 check-ins,
    // pending edit request, latest committee comment, stays.
    const [members, legs, checkins, editRequest, comment, stays] = await Promise.all([
      pool.query('SELECT name, email, is_rep, housing_block FROM group_members WHERE group_id = $1 ORDER BY is_rep DESC, name', [id]),
      pool.query(
        `SELECT l.id, l.seq, l.from_city, l.from_station, l.to_city, l.to_station, l.mode, l.train_no, l.depart_at, l.arrive_at,
                t.id AS ticket_id, t.review_status, t.parse_status
           FROM itinerary_legs l LEFT JOIN tickets t ON t.leg_id = l.id
          WHERE l.itinerary_id = $1 ORDER BY l.seq`, [group.itinerary_id]),
      pool.query(
        `SELECT kind, place_label, latitude::float8 AS latitude, longitude::float8 AS longitude, taken_at
           FROM checkins WHERE group_id = $1 ORDER BY taken_at DESC, id DESC LIMIT 5`, [id]),
      pool.query(
        `SELECT id, reason, created_at FROM itinerary_edit_requests WHERE itinerary_id = $1 AND status = 'pending'`,
        [group.itinerary_id]),
      pool.query(
        `SELECT c.body, c.at AS created_at, u.name AS author FROM review_comments c JOIN users u ON u.id = c.author_id
          WHERE c.itinerary_id = $1 ORDER BY c.at DESC LIMIT 1`, [group.itinerary_id]),
      pool.query(
        `SELECT seq, name, city, state, address, location_link, check_in::text AS check_in, check_out::text AS check_out
           FROM itinerary_stays WHERE itinerary_id = $1 ORDER BY seq`, [group.itinerary_id]),
    ]);
    res.json({
      group, members: members.rows, legs: legs.rows, stays: stays.rows, checkins: checkins.rows,
      edit_request: editRequest.rows[0] ?? null, latest_comment: comment.rows[0] ?? null,
    });
  });

  return router;
}
