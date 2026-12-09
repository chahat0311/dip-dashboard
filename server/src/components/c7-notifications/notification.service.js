// FILE: c7-notifications/notification.service.js  (rules for notifications)
// Called by: notification.controller.js (the bell's routes) and by other features that send notices
// (c4-tickets/c4.deps.js, controllers/editRequests.js, controllers/reviewController.js, ...).

// C7 Notifications: business rules. Other components import createNotification / notifyGroupReps from here.
import * as repo from './notification.repository.js';

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;
export const MAX_BODY_LENGTH = 500;

// Validate and tidy a notice before saving: kind and body required, body cut to 500 characters.
function clean({ kind, subjectType = null, subjectId = null, body }) {
  if (typeof kind !== 'string' || !kind.trim()) throw new TypeError('notification kind is required');
  if (typeof body !== 'string' || !body.trim()) throw new TypeError('notification body is required');
  if (subjectId != null && !Number.isInteger(Number(subjectId))) throw new TypeError('notification subjectId must be an integer');
  return {
    kind: kind.trim(),
    subjectType: subjectType ?? null,
    subjectId: subjectId == null ? null : Number(subjectId),
    body: body.trim().slice(0, MAX_BODY_LENGTH),
  };
}

/**
 * Create one in-app notification for one user.
 * `db` is a pg Pool or a transaction client: pass your open client so the notice commits (or rolls back)
 * together with the change that caused it.
 *   await createNotification(tx, { userId, kind: 'ticket_flagged', subjectType: 'ticket', subjectId: 12, body: '...' });
 */
export async function createNotification(db, { userId, ...rest }) {
  if (!Number.isInteger(Number(userId))) throw new TypeError('notification userId must be an integer');
  return repo.insertOne(db, { userId: Number(userId), ...clean(rest) });
}

/** Same, addressed to every Rep of a group. Returns the created rows (empty if the group has no Rep). */
export async function notifyGroupReps(db, groupId, fields) {
  if (!Number.isInteger(Number(groupId))) throw new TypeError('groupId must be an integer');
  return repo.insertForGroupReps(db, Number(groupId), clean(fields));
}

// ?limit= from the URL: default 50, at most 100.
function parseLimit(raw) {
  if (raw == null || raw === '') return DEFAULT_LIMIT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, MAX_LIMIT) : DEFAULT_LIMIT;
}

// List + unread count, fetched in parallel.
export async function listMine(db, user, { limit } = {}) {
  const [items, unreadCount] = await Promise.all([
    repo.listForUser(db, user.id, parseLimit(limit)),
    repo.countUnread(db, user.id),
  ]);
  return { items, unread_count: unreadCount };
}

// Returns null when the id is not the caller's (the controller answers 404).
export async function markOneRead(db, user, id) {
  const notification = await repo.markRead(db, user.id, id);
  if (!notification) return null;
  return { notification, unread_count: await repo.countUnread(db, user.id) };
}

export async function markAllMineRead(db, user) {
  const updated = await repo.markAllRead(db, user.id);
  return { updated, unread_count: 0 };
}
