// Registers the pg-boss handler for ticket parse + cross-check (run from src/worker.js).
import { jobsOf, QUEUES } from '../../jobs/boss.js';
import { processTicket } from './ticket.service.js';

export async function registerTicketWorker(boss) {
  await boss.work(QUEUES.ticketParse, { pollingIntervalSeconds: 1 }, async (arg) => {
    for (const job of jobsOf(arg)) await processTicket(job.data.ticketId);
  });
}
