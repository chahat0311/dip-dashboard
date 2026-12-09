// FILE: server/src/controllers/geotags.js  (feature: trip mode + geotagged photos)
// DB tables: settings (key 'trip_mode'), checkins (a geotag = a check-in with photo_key), users,
//            roster_entries + roles (to notify reps), notifications, admin_action_log.
// Storage: photos saved via services/storage.js as photos/<uuid>.jpg, shown through signed URLs.
// Client: client/src/components/geotag/* (TripModeSwitch, TripPanel, GeotagCamera, GeotagGallery).

// Trip mode and geotags (US1, S1.1 / S1.3).
//   GET  /api/v1/trip-mode                 any signed-in user: { on, changed_at }
//   PUT  /api/v1/trip-mode                 head: { on } switches trip mode for every group
//   POST /api/v1/groups/:gid/geotags       the group's rep, only while trip mode is on: a JPEG stamped with
//                                          its coordinates and time (multipart "photo", lat, lon, accuracy,
//                                          taken_at, place_label). Saved as a check-in with a photo, so it also
//                                          shows on the committee's map.
//   GET  /api/v1/groups/:gid/geotags?date= the group's geotags for one day (IST, default today), with photo links
// Each group posts 3 geotags a day while trip mode is on; GEOTAGS_PER_DAY is shown as "n of 3".
import express from 'express';
import multer from 'multer';
import { canAccessGroup, deny, requireRole } from '../middleware/accessControl.js';
import { newKey, putObject, signedUrl } from '../services/storage.js';

export const GEOTAGS_PER_DAY = 3;
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1 } }).single('photo');
export const todayIST = (now = new Date()) => new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);

// Read the trip-mode switch from the settings table.
export async function tripMode(db) {
  const { rows: [row] } = await db.query(`SELECT value, updated_at FROM settings WHERE key = 'trip_mode'`);
  return { on: row?.value?.on === true, changed_at: row?.updated_at ?? null };
}

/** Checks a geotag's fields; returns { geotag } or { error }. */
// Validate the location and time sent with a photo (must be from the last 48 hours, not the future).
export function cleanGeotag(body, now = new Date()) {
  const lat = Number(body.lat);
  const lon = Number(body.lon);
  if (body.lat === '' || body.lat == null || !Number.isFinite(lat) || lat < -90 || lat > 90) return { error: 'The photo needs a location: allow location access and try again.' };
  if (body.lon === '' || body.lon == null || !Number.isFinite(lon) || lon < -180 || lon > 180) return { error: 'The photo needs a location: allow location access and try again.' };
  const takenAt = body.taken_at ? new Date(body.taken_at) : now;
  if (Number.isNaN(takenAt.getTime())) return { error: 'The photo time is not valid.' };
  if (takenAt > new Date(now.getTime() + 5 * 60 * 1000)) return { error: 'The photo time is in the future.' };
  if (takenAt < new Date(now.getTime() - 48 * 3600 * 1000)) return { error: 'Only photos from the last two days can be added.' };
  const accuracy = Number(body.accuracy);
  const place = typeof body.place_label === 'string' ? body.place_label.trim().slice(0, 200) : '';
  return {
    geotag: {
      lat, lon, takenAt: takenAt.toISOString(), place: place || null,
      accuracy: Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null,
    },
  };
}

export function createGeotagRouter(pool) {
  const router = express.Router();

  router.get('/trip-mode', requireRole('rep', 'committee', 'head'), async (_req, res) => {
    res.json({ ...(await tripMode(pool)), geotags_per_day: GEOTAGS_PER_DAY });
  });

  // Head switches trip mode: save the setting, audit it and notify every active rep, in one transaction.
  router.put('/trip-mode', requireRole('head'), async (req, res) => {
    if (typeof req.body?.on !== 'boolean') return deny(res, 422, 'validation', 'Send { "on": true } or { "on": false }.');
    const on = req.body.on;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO settings (key, value, updated_at) VALUES ('trip_mode', $1, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [JSON.stringify({ on })]);
      await client.query(
        `INSERT INTO admin_action_log (actor_id, action, target_type, target_id, detail)
         VALUES ($1, $2, 'setting', 'trip_mode', '{}')`, [req.user.id, on ? 'trip_mode.on' : 'trip_mode.off']);
      // Tell every active rep, so they know to start (or stop) posting geotags.
      await client.query(
        `INSERT INTO notifications (user_id, kind, subject_type, body)
         SELECT u.id, 'trip_mode', 'setting', $1 FROM users u
           JOIN roster_entries re ON re.email = u.email AND re.active
           JOIN roles r ON r.id = re.role_id AND r.code = 'rep'`,
        [on ? `Trip mode is on. Post ${GEOTAGS_PER_DAY} geotagged photos a day from the Home page.` : 'Trip mode is off. Geotags are no longer needed.']);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
    res.json({ ...(await tripMode(pool)), geotags_per_day: GEOTAGS_PER_DAY });
  });

  // Rep posts a photo: scope check, trip mode must be on, file must be a JPEG (starts FF D8 FF),
  // then save the photo and a check-in row, and return how many geotags the group has today.
  router.post('/groups/:gid/geotags', requireRole('rep'), (req, res, next) => upload(req, res, (err) => {
    if (err) return deny(res, 422, 'validation', 'Upload one photo of up to 8 MB.');
    next();
  }), async (req, res) => {
    const gid = Number(req.params.gid);
    if (!Number.isInteger(gid) || !(await canAccessGroup(pool, req.user, gid))) return deny(res, 404, 'not_found', 'Group not found');
    if (!(await tripMode(pool)).on) return deny(res, 409, 'trip_mode_off', 'Geotags open when the Head of DIP turns on trip mode.');
    const buf = req.file?.buffer;
    if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return deny(res, 422, 'validation', 'Upload the photo as a JPEG.');
    const { geotag, error } = cleanGeotag(req.body ?? {});
    if (error) return deny(res, 422, 'validation', error);

    const key = newKey('photos', 'jpg');
    await putObject(key, buf, 'image/jpeg');
    const { rows: [row] } = await pool.query(
      `INSERT INTO checkins (group_id, kind, latitude, longitude, place_label, taken_at, posted_by, photo_key, accuracy_m)
       VALUES ($1, 'Scheduled', $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, taken_at, latitude::float8 AS latitude, longitude::float8 AS longitude, place_label, accuracy_m`,
      [gid, geotag.lat, geotag.lon, geotag.place, geotag.takenAt, req.user.id, key, geotag.accuracy]);
    const { rows: [{ n }] } = await pool.query(
      `SELECT count(*)::int AS n FROM checkins WHERE group_id = $1 AND photo_key IS NOT NULL
         AND (taken_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date`, [gid, todayIST()]);
    res.status(201).json({ geotag: { ...row, photo_url: await signedUrl(key, { ttlSeconds: 3600 }) }, today: n, per_day: GEOTAGS_PER_DAY });
  });

  // One day's geotags (IST date, default today), each with a 1-hour signed photo link.
  router.get('/groups/:gid/geotags', requireRole('rep', 'committee', 'head'), async (req, res) => {
    const gid = Number(req.params.gid);
    if (!Number.isInteger(gid) || !(await canAccessGroup(pool, req.user, gid))) return deny(res, 404, 'not_found', 'Group not found');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date ?? '') ? req.query.date : todayIST();
    const { rows } = await pool.query(
      `SELECT c.id, c.taken_at, c.latitude::float8 AS latitude, c.longitude::float8 AS longitude, c.place_label,
              c.accuracy_m, c.photo_key, u.name AS posted_by
         FROM checkins c JOIN users u ON u.id = c.posted_by
        WHERE c.group_id = $1 AND c.photo_key IS NOT NULL
          AND (c.taken_at AT TIME ZONE 'Asia/Kolkata')::date = $2::date
        ORDER BY c.taken_at`, [gid, day]);
    const items = await Promise.all(rows.map(async ({ photo_key: key, ...r }) => ({ ...r, photo_url: await signedUrl(key, { ttlSeconds: 3600 }) })));
    res.json({ date: day, items, per_day: GEOTAGS_PER_DAY, trip_mode: (await tripMode(pool)).on });
  });

  return router;
}
