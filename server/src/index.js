// API entry point: `npm start`. Starts the job queue, the background jobs (unless a separate worker runs them)
// and the Express app.
import 'dotenv/config';
import { createApp } from './app.js';
import { pool } from './shared/db.js';
import { initBoss } from './shared/jobs.js';
import { registerWorkers } from './workers.js';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Copy server/.env.example to server/.env.');

// If pg-boss cannot start, jobs run inline inside the request instead (A3 3.5 fallback).
const boss = await initBoss();
if (boss && process.env.JOBS_IN_API !== 'false') {
  await registerWorkers(boss, pool);
  console.log('[api] also handling ticket-parse, manifest-export and itinerary-check jobs');
}

const port = Number(process.env.PORT) || 3000;
createApp({ pool }).listen(port, () => console.log(`DIP Dashboard API listening on port ${port}`));
