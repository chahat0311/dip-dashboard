// FILE: c7-notifications/notification.repository.js  (SQL only)
// DB table: notifications (user_id, kind, subject_type, subject_id, body, read_at, emailed_at, created_at);
// users + roles are joined to find a group's reps.

// SQL for C7 in-app notifications. Only C7 writes the notifications table (A3 section 2, rule 1);
// other components call createNotification / notifyGroupReps from notification.service.js.
// `db` is a pg Pool or a pg client, so a caller can insert inside its own transaction.
const COLUMNS = 'id, kind, subject_type, subject_id, body, read_at, emailed_at, created_at';

export async function insertOne(db, { userId, kind, subjectType, subjectId, body }) {
  const { rows } = await db.query(
    `INSERT INTO notifications (user_id, kind, subject_type, subject_id, body)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${COLUMNS}`,
    [userId, kind, subjectType, subjectId, body],
  );
  return rows[0];
}

// One notice for every Rep of a group (a group normally has one).
export async function insertForGroupReps(db, groupId, { kind, subjectType, subjectId, body }) {
  const { rows } = await db.query(
    `INSERT INTO notifications (user_id, kind, subject_type, subject_id, body)
     SELECT u.id, $2, $3, $4, $5
       FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.group_id = $1 AND r.code = 'rep'
     RETURNING ${COLUMNS}`,
    [groupId, kind, subjectType, subjectId, body],
  );
  return rows;
}

// Newest notifications for one user (limit decided by the service).
export async function listForUser(db, userId, limit) {
  const { rows } = await db.query(
    `SELECT ${COLUMNS}
       FROM notifications
      WHERE user_id = $1
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    [userId, limit],
  );
  return rows;
}

export async function countUnread(db, userId) {
  const { rows } = await db.query(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [userId],
  );
  return rows[0].n;
}

// Ownership is part of the WHERE clause: someone else's id looks exactly like a missing id (null -> 404).
// COALESCE keeps the first read time, so marking twice is harmless.
export async function markRead(db, userId, id) {
  const { rows } = await db.query(
    `UPDATE notifications SET read_at = COALESCE(read_at, now())
      WHERE id = $1 AND user_id = $2
      RETURNING ${COLUMNS}`,
    [id, userId],
  );
  return rows[0] ?? null;
}

export async function markAllRead(db, userId) {
  const { rowCount } = await db.query(
    'UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL',
    [userId],
  );
  return rowCount;
}
