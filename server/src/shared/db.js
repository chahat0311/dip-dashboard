// One PostgreSQL connection pool for the whole process (A3: the API and the worker share one database).
import pg from 'pg';

// DATABASE_SSL=true only when connecting to a hosted database from outside its network.
export function createPool(connectionString = process.env.DATABASE_URL) {
  const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false;
  return new pg.Pool({ connectionString, ssl, max: 10 });
}

export const pool = createPool();

// Runs fn(client) inside BEGIN / COMMIT; any error rolls the whole thing back.
export async function withTransaction(fn, db = pool) {
  const client = await db.connect();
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
