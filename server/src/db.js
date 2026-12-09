// FILE: server/src/db.js
// What it does: creates the PostgreSQL connection pool used by the API (index.js -> app.js -> every router).
// Reads env: DATABASE_URL (required), DATABASE_SSL=true on hosted databases such as Render.
// Note: some feature modules use the separate pool in db/index.js instead; both point at the same database.

import pg from 'pg';

// One shared pool for the whole process (A3: one PostgreSQL database for app and worker).
export function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Copy server/.env.example to server/.env.');
  }
  const ssl = process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false;
  return new pg.Pool({ connectionString, ssl, max: 5 });
}
