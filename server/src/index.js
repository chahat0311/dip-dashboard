import 'dotenv/config';
import { createApp } from './app.js';
import { createPool } from './db.js';
import { initBoss } from './jobs/boss.js';

// Background jobs (ticket parsing, manifest export). If pg-boss cannot start, jobs run inline.
await initBoss();

const pool = createPool();
const app = createApp({ pool });
const port = Number(process.env.PORT) || 3000;

app.listen(port, () => {
  console.log(`DIP Dashboard API listening on port ${port}`);
});
