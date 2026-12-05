// S7.4 (US7, A3 C11): geotag data is kept from February to April and purged automatically in May.
//
// What "geotag data" means here: rows in `checkins` (latitude, longitude, time) and, once S1.3 adds them,
// the photo files named by checkins.photo_key. Delay reports carry no location, so they are kept.
//
// The rule, in India time:
//   - During the trip season (1 Feb to 30 Apr) a purge keeps this season's geotags and deletes anything older.
//   - At any other time a purge deletes every geotag taken up to now.
// The automatic purge runs at 00:30 IST on 1 May (pg-boss schedule in the worker). If nothing was running at
// that moment, the first start or check during May catches up. Each purge writes a retention_runs row.
import { deleteObject } from './storage.js';

const IST_OFFSET_MS = 330 * 60 * 1000;
const SEASON_FIRST_MONTH = 2; // February
const SEASON_LAST_MONTH = 4; // April
export const PURGE_MONTH = 5; // May
export const PURGE_CRON = '30 0 1 5 *'; // 00:30 on 1 May
export const PURGE_TZ = 'Asia/Kolkata';

/** Year and month (1-12) of a moment, in India time. */
export function istYearMonth(now) {
  const d = new Date(new Date(now).getTime() + IST_OFFSET_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

/** Midnight IST at the start of the given day, as a Date. */
const istMidnight = (year, month, day) => new Date(Date.UTC(year, month - 1, day) - IST_OFFSET_MS);

export const inSeason = (now) => {
  const { month } = istYearMonth(now);
  return month >= SEASON_FIRST_MONTH && month <= SEASON_LAST_MONTH;
};

/** Geotags taken before this moment are deleted by a purge run at `now`. */
export function purgeCutoff(now) {
  const at = new Date(now);
  return inSeason(at) ? istMidnight(istYearMonth(at).year, SEASON_FIRST_MONTH, 1) : at;
}

/** The trip season a purge at `now` clears: this year's from May on, otherwise last year's. */
export function seasonYear(now) {
  const { year, month } = istYearMonth(now);
  return month >= PURGE_MONTH ? year : year - 1;
}

/** When the next automatic purge is due (00:30 IST on 1 May). */
export function nextScheduledPurge(now) {
  const at = new Date(now);
  const { year } = istYearMonth(at);
  const thisYear = new Date(istMidnight(year, PURGE_MONTH, 1).getTime() + 30 * 60 * 1000);
  return at < thisYear ? thisYear : new Date(istMidnight(year + 1, PURGE_MONTH, 1).getTime() + 30 * 60 * 1000);
}

export const isPurgeMonth = (now) => istYearMonth(now).month === PURGE_MONTH;

const RUN_COLS = `r.id, r.kind, r.trigger, r.season_year, r.cutoff, r.status, r.checkins_deleted, r.photos_deleted,
                  r.photos_failed, r.started_by, u.name AS started_by_name, r.started_at, r.finished_at, r.error`;

async function getRun(db, id) {
  const { rows } = await db.query(
    `SELECT ${RUN_COLS} FROM retention_runs r LEFT JOIN users u ON u.id = r.started_by WHERE r.id = $1`, [id]);
  return rows[0] ?? null;
}

export async function listRuns(db, { limit = 20 } = {}) {
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 100);
  const { rows } = await db.query(
    `SELECT ${RUN_COLS} FROM retention_runs r LEFT JOIN users u ON u.id = r.started_by
      ORDER BY r.started_at DESC, r.id DESC LIMIT $1`, [n]);
  return rows;
}

/** What a purge run right now would delete, for the Head's confirmation step. */
export async function previewPurge(db, { now = new Date() } = {}) {
  const cutoff = purgeCutoff(now);
  const { rows } = await db.query(
    `SELECT count(*)::int AS checkins, count(photo_key)::int AS photos, min(taken_at) AS oldest
       FROM checkins WHERE taken_at < $1`, [cutoff]);
  return {
    cutoff: cutoff.toISOString(),
    in_season: inSeason(now),
    checkins: rows[0].checkins,
    photos: rows[0].photos,
    oldest: rows[0].oldest,
    next_scheduled: nextScheduledPurge(now).toISOString(),
  };
}

async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Deletes geotags older than the cutoff and records the run.
 * Scheduled runs happen at most once per season: returns null when this season's purge already ran.
 * `pool` needs query() and connect(); `removeObject` deletes one stored photo (swapped out in tests).
 */
export async function purgeGeotags(pool, { trigger, startedBy = null, now = new Date(), removeObject = deleteObject }) {
  if (!['scheduled', 'manual'].includes(trigger)) throw new Error(`Unknown purge trigger: ${trigger}`);
  const cutoff = purgeCutoff(now);
  const season = seasonYear(now);

  let runId;
  let photoKeys = [];
  try {
    const claimed = await inTransaction(pool, async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO retention_runs (kind, trigger, season_year, cutoff, status, started_by, started_at)
         VALUES ('geotag_purge', $1, $2, $3, 'running', $4, $5)
         ON CONFLICT (kind, season_year) WHERE trigger = 'scheduled' AND status IN ('running', 'done') DO NOTHING
         RETURNING id`,
        [trigger, season, cutoff, startedBy, now]);
      if (!rows[0]) return null; // this season's automatic purge already ran
      const deleted = await tx.query('DELETE FROM checkins WHERE taken_at < $1 RETURNING photo_key', [cutoff]);
      photoKeys = deleted.rows.map((r) => r.photo_key).filter(Boolean);
      await tx.query(
        `UPDATE retention_runs SET status = 'done', checkins_deleted = $2, finished_at = now() WHERE id = $1`,
        [rows[0].id, deleted.rowCount]);
      if (startedBy != null) {
        await tx.query(
          `INSERT INTO admin_action_log (actor_id, action, target_type, target_id, detail)
           VALUES ($1, 'retention.geotag_purge', 'retention_run', $2, $3)`,
          [startedBy, String(rows[0].id), JSON.stringify({ cutoff, checkins_deleted: deleted.rowCount })]);
      }
      return rows[0].id;
    });
    if (claimed == null) return null;
    runId = claimed;
  } catch (err) {
    // Nothing was deleted (the transaction rolled back). Record the failure so the Head can see it.
    const { rows } = await pool.query(
      `INSERT INTO retention_runs (kind, trigger, season_year, cutoff, status, started_by, started_at, finished_at, error)
       VALUES ('geotag_purge', $1, $2, $3, 'failed', $4, $5, now(), $6) RETURNING id`,
      [trigger, season, cutoff, startedBy, now, String(err.message).slice(0, 500)]);
    return getRun(pool, rows[0].id);
  }

  // Photo files live outside the database, so they are removed after the rows are gone.
  if (photoKeys.length) {
    let removed = 0;
    for (const key of photoKeys) {
      try {
        await removeObject(key);
        removed += 1;
      } catch (err) {
        console.error(`[retention] could not delete photo ${key}:`, err.message);
      }
    }
    await pool.query('UPDATE retention_runs SET photos_deleted = $2, photos_failed = $3 WHERE id = $1',
      [runId, removed, photoKeys.length - removed]);
  }
  return getRun(pool, runId);
}

/** Runs this year's automatic purge if it is May and it has not run yet. Safe to call as often as you like. */
export async function catchUpScheduledPurge(pool, { now = new Date(), removeObject } = {}) {
  if (!isPurgeMonth(now)) return null;
  const run = await purgeGeotags(pool, { trigger: 'scheduled', now, ...(removeObject ? { removeObject } : {}) });
  if (run) console.log(`[retention] May geotag purge: ${run.status}, ${run.checkins_deleted} geotag(s) deleted`);
  return run;
}
