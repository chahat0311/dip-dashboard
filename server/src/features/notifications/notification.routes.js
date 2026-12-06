// C7 in-app notifications (the bell): list mine, mark one read, mark all read.
// Mounted at /api/v1/notifications after loadUser, so req.user is set.
import express from 'express';
import { deny, requireRole } from '../../shared/access.js';
import * as service from './notification.service.js';

// BIGSERIAL ids: digits only. Anything else is simply "not found".
const validId = (value) => /^\d{1,18}$/.test(String(value));

export function createNotificationRouter(db) {
  const router = express.Router();
  router.use(requireRole('rep', 'committee', 'head'));

  // -> { items: [...newest first], unread_count }
  router.get('/', async (req, res) => res.json(await service.listMine(db, req.user, { limit: req.query.limit })));
  // -> { updated, unread_count: 0 }
  router.post('/mark-all-read', async (req, res) => res.json(await service.markAllMineRead(db, req.user)));
  // -> { notification, unread_count }, or 404 when it is not the caller's
  router.post('/:id/read', async (req, res) => {
    const result = validId(req.params.id) ? await service.markOneRead(db, req.user, req.params.id) : null;
    if (!result) return deny(res, 404, 'NOT_FOUND', 'Notification not found');
    res.json(result);
  });
  return router;
}
