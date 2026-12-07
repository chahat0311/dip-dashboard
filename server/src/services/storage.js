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
const KEY_RE = /^(?:(?:tickets|exports|bookings)\/[0-9a-f-]{36}\.(?:pdf|xlsx)|photos\/[0-9a-f-]{36}\.jpg)$/; // photos: geotags; bookings: stays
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
// STORAGE_DRIVER=db keeps files in Postgres (stored_files, migration 020): fine for a demo-sized app, and the
// files survive restarts on hosts with a throwaway disk. Signed links work exactly as for the local driver.
let dbPool;
async function db() {
  dbPool ??= (await import('../db/index.js')).pool;
  return dbPool;
}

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
const secret = () => {
  const s = process.env.STORAGE_SIGNING_SECRET ?? process.env.SESSION_SECRET;
  if (!s) throw new Error('Set STORAGE_SIGNING_SECRET for the local storage driver');
  return s;
};
const sign = (key, exp, dl) =>
  crypto.createHmac('sha256', secret()).update(`${key}|${exp}|${dl ?? ''}`).digest('hex');
const localPath = (key) => path.join(LOCAL_DIR, ...key.split('/'));

export async function putObject(key, buffer, contentType) {
  assertKey(key);
  if (DRIVER === 's3') {
    const { sdk, client, bucket } = await s3();
    await client.send(new sdk.PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType }));
    return;
  }
  if (DRIVER === 'db') {
    await (await db()).query(
      `INSERT INTO stored_files (key, content, content_type) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO UPDATE SET content = EXCLUDED.content, content_type = EXCLUDED.content_type`,
      [key, buffer, contentType ?? TYPES[key.split('.').pop()]]);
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
  if (DRIVER === 'db') {
    const { rows: [row] } = await (await db()).query('SELECT content FROM stored_files WHERE key = $1', [key]);
    if (!row) throw new Error('File not found');
    return row.content;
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
  if (DRIVER === 'db') {
    await (await db()).query('DELETE FROM stored_files WHERE key = $1', [key]);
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
localFilesRouter.get('/signed', async (req, res) => {
  try {
    const { key, exp, sig, dl } = req.query;
    if (typeof key !== 'string' || !KEY_RE.test(key) || !/^\d+$/.test(String(exp))) return res.sendStatus(404);
    if (Number(exp) < Date.now() / 1000) return res.status(410).json({ error: { code: 'LINK_EXPIRED', message: 'This link has expired.' } });
    const expected = Buffer.from(sign(key, exp, dl), 'hex');
    const given = Buffer.from(String(sig ?? ''), 'hex');
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return res.sendStatus(404);
    const data = await getObject(key);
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
