// C7 routes. Mounted in app.js:  app.use('/api/v1/notifications', createNotificationRouter(pool));
// The warden has no in-app notices (A3 role table), so that role gets 403. app.js already runs
// auditDenials on /api/v1, which writes every 401/403/404 to access_log.
import express from 'express';
import { requireRole } from '../../middleware/accessControl.js';
import { notificationHandlers } from './notification.controller.js';

export function createNotificationRouter(db) {
  const router = express.Router();
  const h = notificationHandlers(db);
  router.use(requireRole('rep', 'committee', 'fellow', 'head'));

  router.get('/', h.list);
  router.post('/mark-all-read', h.markAllRead);
  router.post('/:id/read', h.markRead);
  return router;
}
