export function deny(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return deny(res, 401, 'UNAUTHENTICATED', 'Login required');
    if (!roles.includes(req.user.role)) return deny(res, 403, 'FORBIDDEN', 'Access denied');
    next();
  };
}

export async function canAccessGroup(db, user, groupId) {
  if (!user || groupId == null) return false;
  if (user.role === 'head') return true;
  if (user.role === 'rep') return String(user.group_id ?? user.groupId) === String(groupId);
  if (!['committee', 'fellow'].includes(user.role)) return false;
  const { rows } = await db.query(
    'SELECT group_id FROM group_assignments WHERE user_id = $1 AND group_id = $2',
    [user.id, groupId]);
  return rows.length > 0;
}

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
