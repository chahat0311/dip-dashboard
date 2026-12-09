// FILE: c7-notifications/notification.routes.js
// Routes (under /api/v1/notifications, any signed-in role):
//   GET  /                -> list my notifications + unread count
//   POST /mark-all-read   -> mark all mine read
//   POST /:id/read        -> mark one read (404 if it is not mine)

// C7 routes. Mounted in app.js:  app.use('/api/v1/notifications', createNotificationRouter(pool));
// app.js already runs auditDenials on /api/v1, which writes every 401/403/404 to access_log.
import express from 'express';
import { requireRole } from '../../middleware/accessControl.js';
import { notificationHandlers } from './notification.controller.js';

export function createNotificationRouter(db) {
  const router = express.Router();
  const h = notificationHandlers(db);
  router.use(requireRole('rep', 'committee', 'head'));

  router.get('/', h.list);
  router.post('/mark-all-read', h.markAllRead);
  router.post('/:id/read', h.markRead);
  return router;
}
