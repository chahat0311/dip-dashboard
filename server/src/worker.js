// Worker entry point: `npm run worker`. Same codebase as the API, its own process (A3 section 3).
// Run it with JOBS_IN_API=false on the API so each job is handled in one place.
import 'dotenv/config';
import { pool } from './shared/db.js';
import { initBoss } from './shared/jobs.js';
import { registerWorkers } from './workers.js';

const boss = await initBoss({ worker: true });
if (!boss) {
  console.error('pg-boss could not start; exiting so the host restarts the worker');
  process.exit(1);
}
await registerWorkers(boss, pool);
console.log('[worker] listening for ticket-parse, manifest-export and itinerary-check jobs');

const stop = async () => {
  await boss.stop({ graceful: true, timeout: 20_000 });
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
