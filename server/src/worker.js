// Worker process (A3 section 3): same codebase, own start command:  npm run worker
// If you already have src/worker.js, add the two register calls to it.
import 'dotenv/config';
import { initBoss } from './jobs/boss.js';
import { registerManifestWorker } from './components/c9-manifest/manifest.worker.js';
import { registerTicketWorker } from './components/c4-tickets/ticket.worker.js';
import { registerRetentionWorker } from './components/c11-retention/retention.worker.js';

const boss = await initBoss({ worker: true });
if (!boss) {
  console.error('pg-boss could not start; exiting so the host restarts the worker');
  process.exit(1);
}
await registerTicketWorker(boss);
await registerManifestWorker(boss);
await registerRetentionWorker(boss);
console.log('[worker] listening for ticket-parse, manifest-export and geotag-purge jobs');

const stop = async () => {
  await boss.stop({ graceful: true, timeout: 20_000 });
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
