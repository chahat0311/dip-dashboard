// FILE: server/src/db/index.js
// What it does: a second, module-level PostgreSQL pool plus a transaction helper.
// Used by: the worker (worker.js), tickets (c4), manifest (c9), past projects (c8) and notifications repos.

// Minimal pg wrapper. If you already export a pool / transaction helper, re-export it from here instead.
import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

// Run fn(client) inside BEGIN ... COMMIT. If fn throws, ROLLBACK so no partial writes are left behind.
// The client is always returned to the pool in `finally`.
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
