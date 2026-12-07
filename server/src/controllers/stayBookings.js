// Stay bookings: once the itinerary is approved, the rep submits each stay's booking reference (and, if they
// have it, the confirmation PDF). The committee or head verifies it or sends it back with a note.
//   GET  /api/v1/itineraries/:id/stay-bookings        rep of the group, its committee member, head
//   POST /api/v1/itineraries/:id/stays/:seq/booking   rep: multipart booking_ref, note, optional "file" (PDF)
//   POST /api/v1/stay-bookings/:id/decision           committee, head: { decision: 'verify' | 'flag', note }
import express from 'express';
import multer from 'multer';
import { canAccessGroup, deny, requireRole } from '../middleware/accessControl.js';
import { deleteObject, newKey, putObject, signedUrl } from '../services/storage.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single('file');
const text = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

async function itineraryFor(pool, user, id) {
  const { rows: [it] } = await pool.query('SELECT id, group_id, status FROM itineraries WHERE id = $1', [Number(id) || 0]);
  return it && (await canAccessGroup(pool, user, it.group_id)) ? it : null;
}

export function createStayBookingRouter(pool) {
  const router = express.Router();

  router.get('/itineraries/:id/stay-bookings', requireRole('rep', 'committee', 'head'), async (req, res) => {
    const it = await itineraryFor(pool, req.user, req.params.id);
    if (!it) return deny(res, 404, 'not_found', 'Itinerary not found');
    const { rows } = await pool.query(
      `SELECT s.seq, s.name, s.city, s.state, s.check_in::text AS check_in, s.check_out::text AS check_out,
              b.id AS booking_id, b.booking_ref, b.note, b.file_key, b.review_status, b.review_note, b.created_at
         FROM itinerary_stays s
         LEFT JOIN stay_bookings b ON b.itinerary_id = s.itinerary_id AND b.stay_seq = s.seq
        WHERE s.itinerary_id = $1 ORDER BY s.seq`, [it.id]);
    const items = await Promise.all(rows.map(async ({ booking_id: id, file_key: key, booking_ref: ref, note, review_status: status, review_note: reviewNote, created_at: at, ...stay }) => ({
      ...stay,
      booking: id ? {
        id, booking_ref: ref, note, review_status: status, review_note: reviewNote, created_at: at,
        file_url: key ? await signedUrl(key, { ttlSeconds: 600 }) : null,
      } : null,
    })));
    res.json({ itinerary_status: it.status, items });
  });

  router.post('/itineraries/:id/stays/:seq/booking', requireRole('rep'), (req, res, next) => upload(req, res, (err) => {
    if (err) return deny(res, 422, 'validation', 'Attach one PDF of up to 10 MB.');
    next();
  }), async (req, res) => {
    const it = await itineraryFor(pool, req.user, req.params.id);
    if (!it) return deny(res, 404, 'not_found', 'Itinerary not found');
    if (it.status !== 'Approved') return deny(res, 409, 'not_approved', 'Add booking details after your itinerary is approved.');
    const seq = Number(req.params.seq);
    const { rowCount } = await pool.query('SELECT 1 FROM itinerary_stays WHERE itinerary_id = $1 AND seq = $2', [it.id, seq]);
    if (!rowCount) return deny(res, 404, 'not_found', 'Stay not found');
    const ref = text(req.body?.booking_ref, 60);
    if (!ref || ref.length < 2) return deny(res, 422, 'validation', 'Enter the booking reference or confirmation number.');
    const file = req.file;
    if (file && file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') return deny(res, 422, 'validation', 'Attach the booking as a PDF.');

    const { rows: [old] } = await pool.query('SELECT id, file_key, review_status FROM stay_bookings WHERE itinerary_id = $1 AND stay_seq = $2', [it.id, seq]);
    if (old?.review_status === 'verified') return deny(res, 409, 'verified', 'This booking was already verified by the committee.');
    const key = file ? newKey('bookings', 'pdf') : null;
    if (key) await putObject(key, file.buffer, 'application/pdf');
    await pool.query(
      `INSERT INTO stay_bookings (itinerary_id, stay_seq, booking_ref, note, file_key, submitted_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (itinerary_id, stay_seq) DO UPDATE SET booking_ref = EXCLUDED.booking_ref, note = EXCLUDED.note,
         file_key = COALESCE(EXCLUDED.file_key, stay_bookings.file_key), review_status = 'unreviewed', review_note = NULL,
         submitted_by = EXCLUDED.submitted_by, reviewed_by = NULL, reviewed_at = NULL, created_at = now()`,
      [it.id, seq, ref, text(req.body?.note, 300), key, req.user.id]);
    if (key && old?.file_key) deleteObject(old.file_key).catch(() => {});
    res.status(201).json({ ok: true });
  });

  router.post('/stay-bookings/:id/decision', requireRole('committee', 'head'), async (req, res) => {
    const decision = req.body?.decision;
    const note = text(req.body?.note, 300);
    if (!['verify', 'flag'].includes(decision)) return deny(res, 422, 'validation', 'Choose verify or flag.');
    if (decision === 'flag' && !note) return deny(res, 422, 'validation', 'Say what the rep needs to fix.');
    const { rows: [b] } = await pool.query(
      `SELECT b.id, b.stay_seq, i.id AS itinerary_id, i.group_id, s.name FROM stay_bookings b
         JOIN itineraries i ON i.id = b.itinerary_id
         JOIN itinerary_stays s ON s.itinerary_id = b.itinerary_id AND s.seq = b.stay_seq
        WHERE b.id = $1`, [Number(req.params.id) || 0]);
    if (!b || !(await canAccessGroup(pool, req.user, b.group_id))) return deny(res, 404, 'not_found', 'Booking not found');
    await pool.query(
      `UPDATE stay_bookings SET review_status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() WHERE id = $1`,
      [b.id, decision === 'verify' ? 'verified' : 'flagged', note, req.user.id]);
    if (decision === 'flag') {
      await pool.query(
        `INSERT INTO notifications (user_id, kind, subject_type, subject_id, body)
         SELECT u.id, 'booking_flagged', 'itinerary', $2, $3 FROM users u
           JOIN roster_entries re ON re.email = u.email AND re.active
           JOIN roles r ON r.id = re.role_id AND r.code = 'rep'
          WHERE re.group_id = $1`,
        [b.group_id, b.itinerary_id, `Your booking for ${b.name} was sent back: ${note}`]);
    }
    res.json({ id: b.id, review_status: decision === 'verify' ? 'verified' : 'flagged' });
  });

  return router;
}
