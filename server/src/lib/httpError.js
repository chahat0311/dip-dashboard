// FILE: server/src/lib/httpError.js
// What it does: shared error/handler helpers for the routers.
//   HttpError    - throw new HttpError(403, 'FORBIDDEN', 'msg') and app.js's error handler turns it into JSON.
//   asyncHandler - wraps an async route so a rejected promise reaches Express's error handler.
//   parseId      - turns a URL :id into a positive integer, or throws 404.

// Small helpers. If your project already has an error class / async wrapper, swap the imports instead.
export class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export function parseId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(404, 'NOT_FOUND', 'Not found');
  return n;
}

// A3 5.1 error shape: {"error": {"code","message","fields"}}. Mount last, only if you have no handler yet.
export function errorHandler(err, req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields ?? {} } });
  }
  console.error(err);
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on our side.', fields: {} } });
}
