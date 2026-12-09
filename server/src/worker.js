// FILE: server/src/worker.js  (background worker, started by `npm run worker`)
// What it does: a second process from the same codebase that only runs queued jobs, no HTTP.
// Jobs it handles (queue names in jobs/boss.js):
//   - ticket-parse      -> components/c4-tickets/ticket.worker.js (reads uploaded ticket PDFs)
//   - manifest-export   -> components/c9-manifest/manifest.worker.js (builds the Excel manifest)
//   - itinerary-check   -> itineraryController.js (runs the automatic itinerary checks)
// When this worker runs, set JOBS_IN_API=false on the API so jobs are not handled twice.

// Worker process (A3 section 3): same codebase, own start command:  npm run worker
// If you already have src/worker.js, add the two register calls to it.
import 'dotenv/config';
import { initBoss } from './jobs/boss.js';
import { registerManifestWorker } from './components/c9-manifest/manifest.worker.js';
import { registerTicketWorker } from './components/c4-tickets/ticket.worker.js';
import { registerItineraryCheckWorker } from './itineraryController.js';
import { pool } from './db/index.js';

// Start pg-boss in worker mode (also runs queue maintenance). Without a queue there is nothing to do, so exit.
const boss = await initBoss({ worker: true });
if (!boss) {
  console.error('pg-boss could not start; exiting so the host restarts the worker');
  process.exit(1);
}
// Subscribe a handler to each queue. pg-boss calls these whenever the API enqueues a job.
await registerTicketWorker(boss);
await registerManifestWorker(boss);
await registerItineraryCheckWorker(boss, pool);
console.log('[worker] listening for ticket-parse, manifest-export and itinerary-check jobs');

// Graceful shutdown: let running jobs finish (up to 20s) before the host stops the process.
const stop = async () => {
  await boss.stop({ graceful: true, timeout: 20_000 });
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
