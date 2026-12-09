// FILE: server/src/controllers/accessLog.js  (feature: Access log page, head only)
// Route: GET /api/v1/access-log[?status=401|403|404]
// DB tables: access_log (written by middleware/accessControl.js auditDenials and by sign-in failures),
//            users + roles (to show who made the request).
// Client: client/src/pages/AccessLogPage.jsx.

// C10 access log screen (US7): the Head of DIP reads the requests the server refused (401/403/404).
// middleware/accessControl.js auditDenials writes the rows; this route only reads them.
import express from 'express';
import { requireRole } from '../middleware/requireRole.js';

export function createAccessLogRouter(pool) {
  const router = express.Router();

  // Newest first, at most 200 rows. ?status=403 narrows to one status code.
  // A signed-out GET /me is the app asking "am I signed in?" on every visit, so it is kept in the table but not shown.
  router.get('/access-log', requireRole('head'), async (req, res) => {
    const status = [401, 403, 404].includes(Number(req.query.status)) ? Number(req.query.status) : null;
    const { rows } = await pool.query(
      `SELECT l.id, l.at, l.method, l.path, l.status, l.reason, u.name AS user_name, u.email AS user_email, r.code AS user_role
         FROM access_log l
         LEFT JOIN users u ON u.id = l.user_id
         LEFT JOIN roles r ON r.id = u.role_id
        WHERE ($1::int IS NULL OR l.status = $1) AND NOT (l.status = 401 AND l.path = '/api/v1/me')
        ORDER BY l.at DESC, l.id DESC LIMIT 200`, [status]);
    res.json(rows);
  });

  return router;
}
