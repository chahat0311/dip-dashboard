import 'dotenv/config';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { initBoss } from './jobs/boss.js';
import { registerManifestWorker } from './components/c9-manifest/manifest.worker.js';
import { registerTicketWorker } from './components/c4-tickets/ticket.worker.js';

// Background jobs (ticket parsing, manifest export). If pg-boss cannot start, jobs run inline.
const boss = await initBoss();

// The API also works through queued jobs, so tickets are read and exports are made even when no separate
// worker is running (local development, or a host with a single process). Set JOBS_IN_API=false when a
// dedicated `npm run worker` process is running.
if (boss && process.env.JOBS_IN_API !== 'false') {
  await registerTicketWorker(boss);
  await registerManifestWorker(boss);
  console.log('[api] also handling ticket-parse and manifest-export jobs');
}

const pool = createPool();
const app = createApp({ pool });
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`DIP Dashboard API listening on port ${port}`);
});
