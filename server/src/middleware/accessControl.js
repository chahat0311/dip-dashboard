// Send the standard JSON error body with the given status.
// FILE: server/src/middleware/accessControl.js  (component C10: access control)
// What it does: role checks, group-scope checks and logging of denied requests.
// DB tables: group_assignments (which committee member looks after which group), access_log (denials).
// Used by: app.js (auditDenials) and most feature routers (requireRole, canAccessGroup).

export function deny(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

// Express middleware: 401 if nobody is signed in, 403 if the signed-in role is not in the allowed list.
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return deny(res, 401, 'UNAUTHENTICATED', 'Login required');
    if (!roles.includes(req.user.role)) return deny(res, 403, 'FORBIDDEN', 'Access denied');
    next();
  };
}

// Can this user see this group?
//   head      -> every group
//   rep       -> only their own group (users.group_id)
//   committee -> only groups assigned to them in group_assignments
export async function canAccessGroup(db, user, groupId) {
  if (!user || groupId == null) return false;
  if (user.role === 'head') return true;
  if (user.role === 'rep') return String(user.group_id ?? user.groupId) === String(groupId);
  if (user.role !== 'committee') return false;
  const { rows } = await db.query(
    'SELECT group_id FROM group_assignments WHERE user_id = $1 AND group_id = $2',
    [user.id, groupId]);
  return rows.length > 0;
}

// Mounted once on /api/v1. After each response finishes, any 401/403/404 is written to access_log
// (user, method, path without query string, status). The Head reads this on the Access log page.
export function auditDenials(db) {
  return (req, res, next) => {
    res.on('finish', () => {
      if (![401, 403, 404].includes(res.statusCode)) return;
      db.query(`INSERT INTO access_log (user_id, method, path, status, reason)
        VALUES ($1,$2,$3,$4,$5)`, [req.user?.id ?? null, req.method,
        req.originalUrl.split('?')[0], res.statusCode, 'Access denied or resource unavailable'])
        .catch(err => console.error('Access log failed:', err.message));
    });
    next();
  };
}
