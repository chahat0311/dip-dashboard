// C9 Manifest export (US2): an Excel file of who leaves and returns on approved trips, made on the job queue.
// The client starts an export, polls it every second, then follows the download link (a 5-minute signed URL).
import express from 'express';
import { parseId } from '../../shared/http.js';
import { requireRole } from '../../shared/access.js';
import * as service from './manifest.service.js';

const router = express.Router();
const EXPORTERS = requireRole('committee', 'head');

router.post('/exports/manifest', EXPORTERS, async (req, res) => {
  const job = await service.requestManifest({ user: req.user, format: req.body?.format, from: req.body?.from, to: req.body?.to });
  res.status(202).json({ export_id: job.id, ...job });
});
router.get('/exports', EXPORTERS, async (req, res) => {
  res.json(await service.listExports({ user: req.user, limit: req.query.limit }));
});
router.get('/exports/:id', EXPORTERS, async (req, res) => {
  res.json(await service.getExport({ user: req.user, id: parseId(req.params.id) }));
});
router.get('/exports/:id/download', EXPORTERS, async (req, res) => {
  res.redirect(302, await service.getDownloadUrl({ user: req.user, id: parseId(req.params.id) }));
});

export default router;
