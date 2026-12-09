// FILE: server/src/controllers/reviewController.js  (feature: committee reviews itineraries)
// Who: committee (assigned groups only) and head (all groups).
// Client: client/src/api/groups.js (decide) used by pages/groups/GroupDetailPage.jsx.
// DB tables: itineraries, groups, group_assignments (scope), review_comments, admin_action_log.
// Routes:
//   GET  /review-queue               latest itineraries waiting for a decision (auto-check passed)
//   POST /itineraries/:id/comments   add a comment without deciding
//   POST /itineraries/:id/decision   { decision: 'approve' | 'request_changes', body }
// After approval the rep can upload tickets (c4-tickets) and the itinerary appears in the manifest.

import express from 'express';
import { requireRole, deny } from '../middleware/accessControl.js';

// Returns [status, code, message] when a decision is not allowed, or null when it is.
function decisionError(itinerary, decision, body, isLatest) {
  if (!['approve', 'request_changes'].includes(decision)) return [422, 'INVALID_DECISION', 'Choose approve or request_changes'];
  if (decision === 'request_changes' && (typeof body !== 'string' || !body.trim())) return [422, 'COMMENT_REQUIRED', 'A comment is required'];
  if (itinerary.status !== 'Pending review' || !isLatest) return [409, 'INVALID_STATE', 'Only the latest pending itinerary can be decided'];
  if (itinerary.auto_check_status !== 'Passed') return [409, 'AUTO_CHECK_NOT_PASSED', 'The automated check must pass first'];
  return null;
}

export function createReviewRouter(db) {
  const router = express.Router();
  const reviewers = requireRole('committee', 'head');
  const approvers = requireRole('committee', 'head');
  const validId = value => /^\d+$/.test(String(value));
  // SQL fragment reused below: head sees everything, committee only groups in group_assignments.
  const scope = `($2::boolean OR i.group_id IN
    (SELECT group_id FROM group_assignments WHERE user_id = $3))`;
  const scopeParams = (id, user) => [id, user.role === 'head', user.id];

  // Keyset paging by itinerary id: fetch limit + 1 rows to know if there is another page.
  router.get('/review-queue', reviewers, async (req, res, next) => {
    try {
      const { group_id, cursor, limit = 50 } = req.query;
      if ((group_id != null && !validId(group_id)) || (cursor != null && !validId(cursor)) ||
          !validId(limit) || Number(limit) < 1 || Number(limit) > 200) {
        return deny(res, 422, 'INVALID_FILTER', 'Invalid group, cursor or limit');
      }
      const { rows } = await db.query(`SELECT i.*, g.code AS group_code, g.title AS group_title
        FROM itineraries i JOIN groups g ON g.id = i.group_id
        WHERE ($1::bigint IS NULL OR i.group_id = $1) AND ${scope}
          AND i.status = 'Pending review' AND i.auto_check_status = 'Passed'
          AND NOT EXISTS (SELECT 1 FROM itineraries newer WHERE newer.group_id = i.group_id AND newer.version > i.version)
          AND ($4::bigint IS NULL OR i.id > $4)
        ORDER BY i.id LIMIT $5`,
        [...scopeParams(group_id ?? null, req.user), cursor ?? null, Number(limit) + 1]);
      const items = rows.slice(0, Number(limit));
      res.json({ items, next_cursor: rows.length > items.length ? String(items.at(-1).id) : null });
    } catch (err) { next(err); }
  });

  // The INSERT ... SELECT only inserts when the itinerary is in the caller's scope (else 404).
  router.post('/itineraries/:id/comments', reviewers, async (req, res, next) => {
    try {
      if (!validId(req.params.id)) return deny(res, 404, 'NOT_FOUND', 'Itinerary not found');
      const body = req.body?.body;
      if (typeof body !== 'string' || !body.trim()) return deny(res, 422, 'COMMENT_REQUIRED', 'Enter a comment');
      const { rows } = await db.query(`INSERT INTO review_comments (itinerary_id, author_id, body)
        SELECT i.id, $3, $4 FROM itineraries i WHERE i.id = $1 AND ${scope} RETURNING *`,
        [...scopeParams(req.params.id, req.user), body.trim()]);
      if (!rows[0]) return deny(res, 404, 'NOT_FOUND', 'Itinerary not found');
      res.status(201).json(rows[0]);
    } catch (err) { next(err); }
  });

  // Decision runs in one transaction: lock the itinerary, validate, update status, save the comment,
  // write an audit row.
  router.post('/itineraries/:id/decision', approvers, async (req, res, next) => {
    if (!validId(req.params.id)) return deny(res, 404, 'NOT_FOUND', 'Itinerary not found');
    let tx;
    try {
      tx = await db.connect();
      await tx.query('BEGIN');
      const { rows } = await tx.query(`SELECT i.* FROM itineraries i WHERE i.id = $1 AND ${scope} FOR UPDATE`, scopeParams(req.params.id, req.user));
      const itinerary = rows[0];
      if (!itinerary) {
        await tx.query('ROLLBACK');
        return deny(res, 404, 'NOT_FOUND', 'Itinerary not found');
      }
      const { decision, body } = req.body || {};
      const latest = await tx.query('SELECT 1 FROM itineraries WHERE group_id = $1 AND version > $2 LIMIT 1', [itinerary.group_id, itinerary.version]);
      const error = decisionError(itinerary, decision, body, latest.rows.length === 0);
      if (error) {
        await tx.query('ROLLBACK');
        return deny(res, ...error);
      }
      // The UPDATE repeats the state checks, so a change made by someone else in between gives 409.
      const status = decision === 'approve' ? 'Approved' : 'Changes requested';
      const updated = await tx.query(`UPDATE itineraries i SET status = $2, approved_by = $3,
        approved_at = CASE WHEN $2 = 'Approved' THEN now() ELSE NULL END
        WHERE i.id = $1 AND i.status = 'Pending review' AND i.auto_check_status = 'Passed'
          AND NOT EXISTS (SELECT 1 FROM itineraries newer WHERE newer.group_id = i.group_id AND newer.version > i.version)
        RETURNING i.*`, [itinerary.id, status, decision === 'approve' ? req.user.id : null]);
      if (!updated.rows[0]) {
        await tx.query('ROLLBACK');
        return deny(res, 409, 'INVALID_STATE', 'Itinerary changed; reload before deciding');
      }
      if (typeof body === 'string' && body.trim()) {
        await tx.query('INSERT INTO review_comments (itinerary_id, author_id, body, decision) VALUES ($1,$2,$3,$4)', [itinerary.id, req.user.id, body.trim(), decision]);
      }
      await tx.query(`INSERT INTO admin_action_log (actor_id, action, target_type, target_id, detail)
        VALUES ($1,$2,'itinerary',$3,$4)`, [req.user.id, `itinerary.${decision}`, String(itinerary.id), JSON.stringify({ before: itinerary.status, after: status, version: itinerary.version })]);
      await tx.query('COMMIT');
      res.json(updated.rows[0]);
    } catch (err) {
      if (tx) await tx.query('ROLLBACK').catch(() => {});
      next(err);
    } finally { tx?.release(); }
  });
  return router;
}
