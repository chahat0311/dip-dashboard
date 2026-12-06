// C10 access control (US7): who may call what. The server decides; hidden buttons in the UI are cosmetic.
//   requireRole   blocks a route unless the signed-in user has one of the roles
//   canAccessGroup / visibleGroupIds   group scope: rep = own group, committee = assigned groups, head = all
//   auditDenials  writes every refused request (401/403/404) to access_log
export function deny(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return deny(res, 401, 'UNAUTHENTICATED', 'Please sign in again.');
    if (!roles.includes(req.user.role)) return deny(res, 403, 'FORBIDDEN', 'This page is outside your role.');
    next();
  };
}

export async function canAccessGroup(db, user, groupId) {
  if (!user || groupId == null) return false;
  if (user.role === 'head') return true;
  if (user.role === 'rep') return String(user.group_id) === String(groupId);
  if (user.role !== 'committee') return false;
  const { rows } = await db.query('SELECT 1 FROM group_assignments WHERE user_id = $1 AND group_id = $2', [user.id, groupId]);
  return rows.length > 0;
}

// The group ids a user may see; null means "all groups" (head).
export async function visibleGroupIds(db, user) {
  if (user.role === 'head') return null;
  if (user.role === 'rep') return [Number(user.group_id)];
  if (user.role !== 'committee') return [];
  const { rows } = await db.query('SELECT group_id FROM group_assignments WHERE user_id = $1', [user.id]);
  return rows.map((r) => r.group_id);
}

export function auditDenials(db) {
  return (req, res, next) => {
    res.on('finish', () => {
      if (![401, 403, 404].includes(res.statusCode)) return;
      db.query('INSERT INTO access_log (user_id, method, path, status, reason) VALUES ($1, $2, $3, $4, $5)',
        [req.user?.id ?? null, req.method, req.originalUrl.split('?')[0], res.statusCode, 'Access denied or resource unavailable'])
        .catch((err) => console.error('Access log failed:', err.message));
    });
    next();
  };
}
