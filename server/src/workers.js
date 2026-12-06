// Background jobs on the pg-boss queue (A3 D2): read ticket PDFs, build Excel manifests, run itinerary auto-checks.
// Both entry points call this: worker.js (a dedicated process) and index.js (the API also runs them unless
// JOBS_IN_API=false, so a single free host still works).
import { registerTicketWorker } from './features/tickets/ticket.service.js';
import { registerManifestWorker } from './features/manifest/manifest.service.js';
import { registerItineraryCheckWorker } from './features/itineraries/itinerary.routes.js';

export async function registerWorkers(boss, pool) {
  await registerTicketWorker(boss);
  await registerManifestWorker(boss);
  await registerItineraryCheckWorker(boss, pool);
}
