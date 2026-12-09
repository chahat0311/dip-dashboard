// FILE: server/src/middleware/requireRole.js
// What it does: same idea as requireRole in accessControl.js, but passes an HttpError to next()
// so the error goes through app.js's error handler. Used by the tickets/manifest/past-projects components.

// Route-level role guard (the server decides; hidden buttons in the UI are cosmetic).
// If your C10 middleware already has an equivalent that also writes AccessLog, use that instead.
import { HttpError } from '../lib/httpError.js';

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user) return next(new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.'));
  if (!roles.includes(req.user.role)) {
    return next(new HttpError(403, 'FORBIDDEN', 'This page is outside your role.'));
  }
  return next();
};
