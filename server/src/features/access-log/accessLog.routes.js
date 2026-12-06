// C10 access log screen (US7): the Head of DIP reads the requests the server refused (401/403/404).
// shared/access.js auditDenials writes the rows; this route only reads them. Mounted at /api/v1/access-log.
import express from 'express';
import { pool } from '../../shared/db.js';
import { requireRole } from '../../shared/access.js';

const router = express.Router();

// Newest first, at most 200 rows. ?status=403 narrows to one status code.
// A signed-out GET /me is the app asking "am I signed in?" on every visit, so it is kept in the table but not shown.
router.get('/', requireRole('head'), async (req, res) => {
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

export { router as accessLogRouter };
