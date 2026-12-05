// S7.4 (A3 C11): the worker owns the automatic May geotag purge.
// pg-boss fires the job at 00:30 IST on 1 May; purgeGeotags makes sure it only runs once per season.
import { pool } from '../../db/index.js';
import { jobsOf, QUEUES } from '../../jobs/boss.js';
import { catchUpScheduledPurge, PURGE_CRON, PURGE_TZ, purgeGeotags } from '../../services/retention.js';

export async function registerRetentionWorker(boss) {
  await boss.work(QUEUES.geotagPurge, async (arg) => {
    for (const job of jobsOf(arg)) {
      const run = await purgeGeotags(pool, { trigger: 'scheduled' });
      console.log(`[retention] job ${job.id}: ${run ? `${run.status}, ${run.checkins_deleted} geotag(s) deleted` : 'already ran this season'}`);
    }
  });
  await boss.schedule(QUEUES.geotagPurge, PURGE_CRON, {}, { tz: PURGE_TZ });
  // If the worker was down on 1 May, run the missed purge now (does nothing outside May or if it already ran).
  await catchUpScheduledPurge(pool).catch((err) => console.error('[retention] catch-up failed:', err.message));
}
