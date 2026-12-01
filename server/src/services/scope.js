// Group scope (A3 1.3, D4/D5): visibility comes from role + GroupAssignment, never from the client.
// Assumes req.user = { id, role: 'rep'|'committee'|'fellow'|'head'|'warden', group_id } from your C10 middleware,
// and a group_assignments(group_id, user_id) table.
import { pool } from '../db/index.js';

const groupOf = (u) => u.group_id ?? u.groupId;

export async function canAccessGroup(user, groupId, db = pool) {
  switch (user.role) {
    case 'head':
      return true;
    case 'rep':
      return Number(groupOf(user)) === Number(groupId);
    case 'committee':
    case 'fellow': {
      const { rowCount } = await db.query(
        'SELECT 1 FROM group_assignments WHERE group_id = $1 AND user_id = $2 LIMIT 1',
        [groupId, user.id],
      );
      return rowCount > 0;
    }
    default:
      return false;
  }
}

/** null means "all groups". */
export async function visibleGroupIds(user, db = pool) {
  switch (user.role) {
    case 'head':
    case 'warden':
      return null;
    case 'rep':
      return [Number(groupOf(user))];
    case 'committee':
    case 'fellow': {
      const { rows } = await db.query('SELECT group_id FROM group_assignments WHERE user_id = $1', [user.id]);
      return rows.map((r) => r.group_id);
    }
    default:
      return [];
  }
}
