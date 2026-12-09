// FILE: c4-tickets/ticket.worker.js
// What it does: subscribes to the "ticket-parse" queue. Each job is { ticketId } and is handed to
// ticket.service.js processTicket (read the PDF, fill fields, run the cross-checks).
// Registered by: src/worker.js, and by src/index.js when the API also runs jobs.

// Registers the pg-boss handler for ticket parse + cross-check (run from src/worker.js).
import { jobsOf, QUEUES } from '../../jobs/boss.js';
import { processTicket } from './ticket.service.js';

export async function registerTicketWorker(boss) {
  await boss.work(QUEUES.ticketParse, { pollingIntervalSeconds: 1 }, async (arg) => {
    for (const job of jobsOf(arg)) await processTicket(job.data.ticketId);
  });
}
