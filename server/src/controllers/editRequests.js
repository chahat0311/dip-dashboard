// FILE: server/src/controllers/editRequests.js  (feature: rep asks to edit a locked itinerary)
// DB tables: itineraries, itinerary_edit_requests (one pending request per itinerary), admin_action_log.
// Client: client/src/api/groups.js, called from the Itinerary page (rep asks) and the group page (committee decides).

// A submitted itinerary is locked for the rep. To change it they ask, with a reason:
//   POST /api/v1/itineraries/:id/edit-requests   rep of that group     { reason }
//   POST /api/v1/edit-requests/:id/decision      committee or head     { decision: 'allow' | 'decline' }
// Allowing sets the itinerary to 'Changes requested', which unlocks the rep's form
// (and the 011 trigger sends the rep a notification).
import express from 'express';
import { canAccessGroup, deny, requireRole } from '../middleware/accessControl.js';

export function createEditRequestRouter(pool) {
  const router = express.Router();

  // Rep: validate the reason, load the latest version of the itinerary, check it is the rep's group and locked.
  router.post('/itineraries/:id/edit-requests', requireRole('rep'), async (req, res) => {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5 || reason.length > 500) {
      return deny(res, 422, 'validation', 'Say briefly why you need to edit it (5 to 500 characters).');
    }
    const { rows: [it] } = await pool.query(
      `SELECT id, group_id, status FROM itineraries i WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM itineraries n WHERE n.group_id = i.group_id AND n.version > i.version)`,
      [Number(req.params.id) || 0]);
    if (!it || !(await canAccessGroup(pool, req.user, it.group_id))) return deny(res, 404, 'not_found', 'Itinerary not found');
    if (!['Pending review', 'Approved'].includes(it.status)) {
      return deny(res, 409, 'not_locked', 'This itinerary can already be edited.');
    }
    // The partial unique index only allows one pending request; DO NOTHING + no row back = already asked.
    const { rows: [request] } = await pool.query(
      `INSERT INTO itinerary_edit_requests (itinerary_id, reason, requested_by) VALUES ($1, $2, $3)
       ON CONFLICT (itinerary_id) WHERE status = 'pending' DO NOTHING RETURNING *`,
      [it.id, reason, req.user.id]);
    if (!request) return deny(res, 409, 'already_requested', 'You have already asked to edit this itinerary.');
    res.status(201).json(request);
  });

  // Committee/head: lock the pending request, check scope, record the decision, unlock the itinerary
  // when allowed, and write an audit row - all in one transaction.
  router.post('/edit-requests/:id/decision', requireRole('committee', 'head'), async (req, res) => {
    const decision = req.body?.decision;
    if (!['allow', 'decline'].includes(decision)) return deny(res, 422, 'validation', 'Choose allow or decline.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: [r] } = await client.query(
        `SELECT r.id, r.itinerary_id, i.group_id FROM itinerary_edit_requests r JOIN itineraries i ON i.id = r.itinerary_id
          WHERE r.id = $1 AND r.status = 'pending' FOR UPDATE OF r`, [Number(req.params.id) || 0]);
      if (!r || !(await canAccessGroup(client, req.user, r.group_id))) {
        await client.query('ROLLBACK');
        return deny(res, 404, 'not_found', 'Request not found');
      }
      await client.query(
        `UPDATE itinerary_edit_requests SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1`,
        [r.id, decision === 'allow' ? 'allowed' : 'declined', req.user.id]);
      if (decision === 'allow') {
        await client.query(
          `UPDATE itineraries SET status = 'Changes requested', approved_by = NULL, approved_at = NULL WHERE id = $1`,
          [r.itinerary_id]);
      }
      await client.query(
        `INSERT INTO admin_action_log (actor_id, action, target_type, target_id, detail)
         VALUES ($1, $2, 'itinerary', $3, '{}')`, [req.user.id, `itinerary.edit_${decision}`, String(r.itinerary_id)]);
      await client.query('COMMIT');
      res.json({ id: r.id, status: decision === 'allow' ? 'allowed' : 'declined' });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  });

  return router;
}
