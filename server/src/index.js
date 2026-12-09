// FILE: server/src/index.js  (API entry point, started by `npm start` / `npm run dev`)
// What it does: boots the web API process.
//   1. Starts pg-boss (the job queue that lives in our PostgreSQL database, see jobs/boss.js).
//   2. Opens the shared PostgreSQL connection pool (db.js).
//   3. Optionally registers the background job handlers in this same process.
//   4. Builds the Express app (app.js) and listens on PORT (default 3000).
// Reads env: DATABASE_URL, PORT, JOBS_IN_API (plus everything app.js / boss.js read).

import 'dotenv/config';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { initBoss } from './jobs/boss.js';
import { registerManifestWorker } from './components/c9-manifest/manifest.worker.js';
import { registerTicketWorker } from './components/c4-tickets/ticket.worker.js';
import { registerItineraryCheckWorker } from './itineraryController.js';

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

// Build the Express app with the real database pool and start serving HTTP requests.
const app = createApp({ pool });
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`DIP Dashboard API listening on port ${port}`);
});
