import 'dotenv/config';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { initBoss } from './jobs/boss.js';
import { registerManifestWorker } from './components/c9-manifest/manifest.worker.js';
import { registerTicketWorker } from './components/c4-tickets/ticket.worker.js';
import { registerItineraryCheckWorker } from './itineraryController.js';
import { catchUpScheduledPurge } from './services/retention.js';

// Background jobs (ticket parsing, manifest export). If pg-boss cannot start, jobs run inline.
const boss = await initBoss();
const pool = createPool();

// The API also works through queued jobs, so tickets are read, exports are made and itineraries are checked
// even when no separate worker is running (local development, or a host with a single process).
// Set JOBS_IN_API=false when a dedicated `npm run worker` process is running.
if (boss && process.env.JOBS_IN_API !== 'false') {
  await registerTicketWorker(boss);
  await registerManifestWorker(boss);
  await registerItineraryCheckWorker(boss, pool);
  console.log('[api] also handling ticket-parse, manifest-export and itinerary-check jobs');
}

const app = createApp({ pool });
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`DIP Dashboard API listening on port ${port}`);
});

// S7.4 safety net: the worker schedules the May geotag purge, but the deployed site may run without a worker.
// So the API also checks at start-up and every 6 hours. Outside May, or once the purge has run, this does nothing.
const checkPurge = () => catchUpScheduledPurge(pool).catch((err) => console.error('[retention] check failed:', err.message));
checkPurge();
setInterval(checkPurge, 6 * 60 * 60 * 1000).unref();
