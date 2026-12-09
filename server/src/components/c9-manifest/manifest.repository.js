// FILE: c9-manifest/manifest.repository.js  (SQL only)
// DB tables: writes export_jobs (status queued -> running -> ready/failed, file_key of the .xlsx);
// reads itineraries, itinerary_legs, groups and delay_reports (delays reported by reps on the Tracking feature).

// SQL for C9. Writes only export_jobs (A3 section 2, rule 1); reads itineraries / legs / groups / delay_reports
// of C2, C5 and C1 (in the A3 layering these are reads through those services - swap if you have them).

export async function insertJob(db, { requestedBy, format, fromDate, toDate }) {
  const { rows } = await db.query(
    `INSERT INTO export_jobs (requested_by, format, from_date, to_date)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [requestedBy, format, fromDate, toDate],
  );
  return rows[0];
}

export async function getJob(db, id) {
  const { rows } = await db.query('SELECT * FROM export_jobs WHERE id = $1', [id]);
  return rows[0] ?? null;
}

// Only the person who asked for an export can see or download it.
export async function getJobForRequester(db, id, userId) {
  const { rows } = await db.query('SELECT * FROM export_jobs WHERE id = $1 AND requested_by = $2', [id, userId]);
  return rows[0] ?? null;
}

export async function listRecent(db, userId, limit) {
  const { rows } = await db.query(
    'SELECT * FROM export_jobs WHERE requested_by = $1 ORDER BY created_at DESC, id DESC LIMIT $2',
    [userId, limit],
  );
  return rows;
}

/** queued -> running. Returns false if another worker already took it or it is finished. */
export async function markRunning(db, id) {
  const { rowCount } = await db.query(
    "UPDATE export_jobs SET status = 'running', error = NULL WHERE id = $1 AND status IN ('queued','running')",
    [id],
  );
  return rowCount > 0;
}

export async function markReady(db, id, fileKey) {
  await db.query(
    "UPDATE export_jobs SET status = 'ready', file_key = $2, generated_at = now() WHERE id = $1",
    [id, fileKey],
  );
}

export async function markFailed(db, id, message) {
  await db.query("UPDATE export_jobs SET status = 'failed', error = $2 WHERE id = $1", [id, String(message).slice(0, 500)]);
}

/**
 * Approved-only legs with the latest reported delay, sorted strictly by departure date (IST), then group.
 * groupIds === null means all groups (head); an array limits to assigned groups (committee).
 * A delay report counts for a leg when it names that leg, or - if it names no leg - when it was filed
 * between 6 h before departure and 12 h after arrival. A leg-specific report wins over a general one.
 */
export async function fetchManifestRows(db, { groupIds, fromDate, toDate }) {
  const { rows } = await db.query(
    `SELECT l.id AS leg_id, l.seq, l.mode, l.train_no,
            l.from_city, l.from_station, l.to_city, l.to_station, l.depart_at, l.arrive_at,
            g.id AS group_id, g.code AS group_code, g.title AS group_title,
            dr.minutes AS delay_minutes
       FROM itineraries i
       JOIN groups g ON g.id = i.group_id
       JOIN itinerary_legs l ON l.itinerary_id = i.id
       LEFT JOIN LATERAL (
              SELECT d.minutes
                FROM delay_reports d
               WHERE d.group_id = i.group_id
                 AND ( d.leg_id = l.id
                    OR ( d.leg_id IS NULL
                         AND d.created_at BETWEEN l.depart_at - interval '6 hours' AND l.arrive_at + interval '12 hours') )
               ORDER BY (d.leg_id = l.id) IS TRUE DESC, d.created_at DESC
               LIMIT 1) dr ON true
      WHERE i.status = 'Approved'
        AND ($1::int[] IS NULL OR i.group_id = ANY($1::int[]))
        AND ($2::date IS NULL OR (l.depart_at AT TIME ZONE 'Asia/Kolkata')::date >= $2::date)
        AND ($3::date IS NULL OR (l.depart_at AT TIME ZONE 'Asia/Kolkata')::date <= $3::date)
      ORDER BY (l.depart_at AT TIME ZONE 'Asia/Kolkata')::date ASC, g.code ASC, l.depart_at ASC, l.seq ASC`,
    [groupIds, fromDate, toDate],
  );
  return rows;
}
