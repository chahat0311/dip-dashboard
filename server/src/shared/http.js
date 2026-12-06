// Errors and request helpers shared by every feature.
// Throw an HttpError anywhere in a route: app.js turns it into {"error": {"code", "message", "fields"}} (A3 5.1).
// Express 5 forwards errors from async handlers by itself, so routes need no try/catch wrapper.
import multer from 'multer';

export class HttpError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

// Ids in the URL must be positive whole numbers; anything else is simply "not found".
export function parseId(value) {
  const n = Number(value);
  if (!/^\d{1,15}$/.test(String(value)) || n <= 0) throw new HttpError(404, 'NOT_FOUND', 'Not found');
  return n;
}

// Accepts one uploaded file (kept in memory) under `field`; a file over maxBytes answers 413 with tooLarge.
export function singleUpload(field, maxBytes, tooLarge) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1 } }).single(field);
  return (req, res, next) => upload(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'FILE_TOO_LARGE', tooLarge));
    return next(new HttpError(422, 'VALIDATION', 'Could not read the upload.', { file: err.message }));
  });
}
