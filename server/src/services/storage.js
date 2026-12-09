// FILE: server/src/services/storage.js  (shared: file storage for ticket PDFs, Excel exports and geotag photos)
// Who calls it: c4-tickets (upload/view tickets), c9-manifest (Excel export), controllers/geotags.js (photos).
// Files are saved under a random key such as tickets/<uuid>.pdf; the database stores only the key.
// Browsers get the file through a short-lived signed URL, never a permanent public link.
// Note: with STORAGE_DRIVER=local on Render's free plan the disk is wiped on every redeploy.

// Object storage with signed, time-limited URLs (A3 1.2, 5.1: random keys, 5-minute signed URLs).
//   STORAGE_DRIVER=local (default)  files on disk, signed URLs served by localFilesRouter below
//   STORAGE_DRIVER=s3               S3/GCS-compatible bucket (needs @aws-sdk/client-s3 + s3-request-presigner)
// Env: STORAGE_LOCAL_DIR, STORAGE_SIGNING_SECRET (local), S3_BUCKET, S3_REGION, S3_ENDPOINT (optional)
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express from 'express';

const DRIVER = process.env.STORAGE_DRIVER ?? 'local';
const LOCAL_DIR = path.resolve(process.env.STORAGE_LOCAL_DIR ?? './storage');
// Only keys of these exact shapes are accepted, so a request can never reach other files on disk.
const KEY_RE = /^(?:(?:tickets|exports)\/[0-9a-f-]{36}\.(?:pdf|xlsx)|photos\/[0-9a-f-]{36}\.jpg)$/; // photos: geotags
const TYPES = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
};

export const newKey = (prefix, ext) => `${prefix}/${crypto.randomUUID()}.${ext}`;

function assertKey(key) {
  if (!KEY_RE.test(key)) throw new Error('Invalid storage key');
}

// ---------- S3 ----------
// The S3 SDK is loaded lazily, only when STORAGE_DRIVER=s3 (it is not installed by default).
let s3Promise;
async function s3() {
  s3Promise ??= (async () => {
    const sdk = await import('@aws-sdk/client-s3');
    const presigner = await import('@aws-sdk/s3-request-presigner');
    const client = new sdk.S3Client({
      region: process.env.S3_REGION ?? 'auto',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(process.env.S3_ENDPOINT),
    });
    return { sdk, presigner, client, bucket: process.env.S3_BUCKET };
  })();
  return s3Promise;
}

// ---------- local ----------
// Local driver: URLs are signed with an HMAC of key + expiry (+ download name) using STORAGE_SIGNING_SECRET.
const secret = () => {
  const s = process.env.STORAGE_SIGNING_SECRET ?? process.env.SESSION_SECRET;
  if (!s) throw new Error('Set STORAGE_SIGNING_SECRET for the local storage driver');
  return s;
};
const sign = (key, exp, dl) =>
  crypto.createHmac('sha256', secret()).update(`${key}|${exp}|${dl ?? ''}`).digest('hex');
const localPath = (key) => path.join(LOCAL_DIR, ...key.split('/'));

// Save a file. getObject reads it back, deleteObject removes it.
export async function putObject(key, buffer, contentType) {
  assertKey(key);
  if (DRIVER === 's3') {
    const { sdk, client, bucket } = await s3();
    await client.send(new sdk.PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType }));
    return;
  }
  await fs.mkdir(path.dirname(localPath(key)), { recursive: true });
  await fs.writeFile(localPath(key), buffer);
}

export async function getObject(key) {
  assertKey(key);
  if (DRIVER === 's3') {
    const { sdk, client, bucket } = await s3();
    const out = await client.send(new sdk.GetObjectCommand({ Bucket: bucket, Key: key }));
    return Buffer.from(await out.Body.transformToByteArray());
  }
  return fs.readFile(localPath(key));
}

export async function deleteObject(key) {
  assertKey(key);
  if (DRIVER === 's3') {
    const { sdk, client, bucket } = await s3();
    await client.send(new sdk.DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return;
  }
  await fs.rm(localPath(key), { force: true });
}

/** URL valid for `ttlSeconds` (default 5 minutes). `downloadName` forces a download with that file name. */
export async function signedUrl(key, { ttlSeconds = 300, downloadName } = {}) {
  assertKey(key);
  if (DRIVER === 's3') {
    const { sdk, presigner, client, bucket } = await s3();
    return presigner.getSignedUrl(
      client,
      new sdk.GetObjectCommand({
        Bucket: bucket,
        Key: key,
        ResponseContentDisposition: downloadName ? `attachment; filename="${downloadName}"` : 'inline',
      }),
      { expiresIn: ttlSeconds },
    );
  }
  // Local driver: build /api/v1/files/signed?key&exp&sig[&dl], handled by localFilesRouter below.
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const qs = new URLSearchParams({ key, exp: String(exp), sig: sign(key, exp, downloadName) });
  if (downloadName) qs.set('dl', downloadName);
  return `/api/v1/files/signed?${qs}`;
}

/**
 * Serves local files for signed URLs. Mount BEFORE the session/auth middleware (the signature is the credential):
 *   app.use('/api/v1/files', localFilesRouter);
 */
export const localFilesRouter = express.Router();
// GET /api/v1/files/signed - check key shape, expiry (410 when expired) and signature (constant-time compare),
// then stream the file with safe headers. Any problem answers 404 so nothing leaks.
localFilesRouter.get('/signed', async (req, res) => {
  try {
    const { key, exp, sig, dl } = req.query;
    if (typeof key !== 'string' || !KEY_RE.test(key) || !/^\d+$/.test(String(exp))) return res.sendStatus(404);
    if (Number(exp) < Date.now() / 1000) return res.status(410).json({ error: { code: 'LINK_EXPIRED', message: 'This link has expired.' } });
    const expected = Buffer.from(sign(key, exp, dl), 'hex');
    const given = Buffer.from(String(sig ?? ''), 'hex');
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return res.sendStatus(404);
    const data = await fs.readFile(localPath(key));
    res.set({
      'Content-Type': TYPES[key.split('.').pop()],
      'Content-Disposition': dl ? `attachment; filename="${String(dl).replace(/[^\w.\- ]/g, '_')}"` : 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return res.send(data);
  } catch {
    return res.sendStatus(404);
  }
});
