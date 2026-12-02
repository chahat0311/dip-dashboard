import 'dotenv/config';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { initBoss } from './jobs/boss.js';
import { catchUpScheduledPurge } from './services/retention.js';

// Background jobs (ticket parsing, manifest export). If pg-boss cannot start, jobs run inline.
await initBoss();

const pool = createPool();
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
