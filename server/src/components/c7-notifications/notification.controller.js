// FILE: c7-notifications/notification.controller.js
// What it does: HTTP handlers for the bell. req.user comes from loadUser (authController.js).
// Errors are passed to app.js's error handler with next(err).

// Thin Express handlers for C7 (A3 4.3: controllers check input, call the service, return JSON).
import { deny } from '../../middleware/accessControl.js';
import * as service from './notification.service.js';

// BIGSERIAL ids: digits only, and short enough to be a real id. Anything else is simply "not found".
const validId = (value) => /^\d{1,18}$/.test(String(value));

export const notificationHandlers = (db) => ({
  // GET /notifications -> { items: [...newest first], unread_count }
  async list(req, res, next) {
    try {
      res.json(await service.listMine(db, req.user, { limit: req.query.limit }));
    } catch (err) { next(err); }
  },

  // POST /notifications/:id/read -> { notification, unread_count } | 404
  async markRead(req, res, next) {
    try {
      if (!validId(req.params.id)) return deny(res, 404, 'NOT_FOUND', 'Notification not found');
      const result = await service.markOneRead(db, req.user, req.params.id);
      if (!result) return deny(res, 404, 'NOT_FOUND', 'Notification not found');
      res.json(result);
    } catch (err) { next(err); }
  },

  // POST /notifications/mark-all-read -> { updated, unread_count: 0 }
  async markAllRead(req, res, next) {
    try {
      res.json(await service.markAllMineRead(db, req.user));
    } catch (err) { next(err); }
  },
});
