// FILE: server/src/jobs/boss.js
// What it does: one shared pg-boss instance (a job queue stored in PostgreSQL, schema "pgboss").
// The API enqueues work (ticket PDF parsing, Excel manifest export, itinerary auto-check);
// the worker (worker.js) or the API itself (index.js) picks the jobs up.

// pg-boss singleton (A3 D2: jobs live in the same PostgreSQL database).
// The API process calls initBoss() to enqueue; the worker calls initBoss({ worker: true }) to also run maintenance.
// If pg-boss cannot start, enqueue() returns null and callers fall back to running the job inline (A3 3.5 fallback).
import PgBoss from 'pg-boss';

// Queue names. Producers and consumers must use the same names.
export const QUEUES = { ticketParse: 'ticket-parse', manifestExport: 'manifest-export', itineraryCheck: 'itinerary-check' };

let boss = null;
let starting = null;

export const getBoss = () => boss;

// Start pg-boss once. Concurrent callers share the same `starting` promise.
// The API runs without supervise/schedule (maintenance is left to the worker).
// If start fails we log, reset, and resolve null so callers fall back to inline processing.
export function initBoss({ worker = false } = {}) {
  if (boss) return Promise.resolve(boss);
  if (!starting) {
    starting = (async () => {
      const b = new PgBoss({
        connectionString: process.env.DATABASE_URL,
        schema: process.env.PGBOSS_SCHEMA ?? 'pgboss',
        ...(worker ? {} : { supervise: false, schedule: false }),
      });
      b.on('error', (err) => console.error('[pg-boss]', err.message));
      await b.start();
      if (typeof b.createQueue === 'function') {
        for (const name of Object.values(QUEUES)) {
          await b.createQueue(name).catch(() => {}); // already exists
        }
      }
      boss = b;
      return b;
    })().catch((err) => {
      console.error('[pg-boss] unavailable, jobs will run inline:', err.message);
      starting = null;
      return null;
    });
  }
  return starting;
}

/** Returns the job id, or null when the queue is unavailable (caller then runs the job inline). */
export async function enqueue(queue, data, options = {}) {
  if (!boss) return null;
  try {
    return await boss.send(queue, data, options);
  } catch (err) {
    console.error('[pg-boss] send failed:', err.message);
    return null;
  }
}

/** pg-boss v9 hands the handler one job, v10 hands an array. Normalise. */
export const jobsOf = (arg) => (Array.isArray(arg) ? arg : [arg]);
