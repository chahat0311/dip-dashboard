// FILE: c9-manifest/manifest.worker.js
// What it does: subscribes to the "manifest-export" queue; each job { jobId, groupIds } is built by
// manifest.service.js generateManifest. Registered by src/worker.js (and src/index.js when JOBS_IN_API).

import { jobsOf, QUEUES } from '../../jobs/boss.js';
import { generateManifest } from './manifest.service.js';

export async function registerManifestWorker(boss) {
  await boss.work(QUEUES.manifestExport, { pollingIntervalSeconds: 1 }, async (arg) => {
    for (const job of jobsOf(arg)) await generateManifest(job.data);
  });
}
