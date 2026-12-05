// S7.4 (US7, A3 C11 OpsController): geotag retention. Head only.
//   GET  /api/v1/ops/retention                  list retention runs (A3: 200 [RetentionRun])
//   GET  /api/v1/ops/retention/geotags/preview  what a purge now would delete, and when the next automatic one is
//   POST /api/v1/ops/retention/geotags          run the geotag purge now (A3: 202 {run_id})
//
// Mounted in app.js:  app.use('/api/v1', createRetentionRouter({ pool }))
// The purge is one DELETE, so it runs inside the request (A3 3.5 fallback) and the reply already has the result.
import express from 'express';
import { requireRole } from '../middleware/accessControl.js';
import { listRuns, previewPurge, purgeGeotags } from '../services/retention.js';

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);

export function createRetentionRouter({ pool, now = () => new Date(), removeObject } = {}) {
  const router = express.Router();
  const headOnly = requireRole('head');

  router.get('/ops/retention', headOnly, wrap(async (req, res) => {
    res.json(await listRuns(pool, { limit: req.query.limit }));
  }));

  router.get('/ops/retention/geotags/preview', headOnly, wrap(async (_req, res) => {
    res.json(await previewPurge(pool, { now: now() }));
  }));

  router.post('/ops/retention/geotags', headOnly, wrap(async (req, res) => {
    const run = await purgeGeotags(pool, {
      trigger: 'manual',
      startedBy: req.user.id,
      now: now(),
      ...(removeObject ? { removeObject } : {}),
    });
    res.status(202).json({ run_id: run.id, ...run });
  }));

  return router;
}
