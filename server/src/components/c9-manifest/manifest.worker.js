import { jobsOf, QUEUES } from '../../jobs/boss.js';
import { generateManifest } from './manifest.service.js';

export async function registerManifestWorker(boss) {
  await boss.work(QUEUES.manifestExport, { pollingIntervalSeconds: 1 }, async (arg) => {
    for (const job of jobsOf(arg)) await generateManifest(job.data);
  });
}
