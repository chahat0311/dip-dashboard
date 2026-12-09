// FILE: c9-manifest/manifest.controller.js  (feature: Excel travel manifest - HTTP routes)
// Mounted at /api/v1 through routes/sprint5b.js. Committee and head only.
// Client: client/src/api/exports.js, used by client/src/pages/manifest/ManifestPage.jsx.
// Routes:
//   POST /exports/manifest       start an export (body: format 'xlsx', optional from/to dates) -> 202 + job
//   GET  /exports                my recent exports
//   GET  /exports/:id            one export's status (the page polls this until 'ready')
//   GET  /exports/:id/download   redirect to a 5-minute signed download link

// Thin Express handlers for C9 (A3 5.3). Mount:  app.use('/api/v1', manifestRoutes);
import express from 'express';
import { asyncHandler, parseId } from '../../lib/httpError.js';
import { requireRole } from '../../middleware/requireRole.js';
import * as service from './manifest.service.js';

const router = express.Router();
const EXPORTERS = requireRole('committee', 'head');

router.post('/exports/manifest', EXPORTERS, asyncHandler(async (req, res) => {
  const job = await service.requestManifest({
    user: req.user,
    format: req.body?.format,
    from: req.body?.from,
    to: req.body?.to,
  });
  res.status(202).json({ export_id: job.id, ...job });
}));

router.get('/exports', EXPORTERS, asyncHandler(async (req, res) => {
  res.json(await service.listExports({ user: req.user, limit: req.query.limit }));
}));

router.get('/exports/:id', EXPORTERS, asyncHandler(async (req, res) => {
  res.json(await service.getExport({ user: req.user, id: parseId(req.params.id) }));
}));

router.get('/exports/:id/download', EXPORTERS, asyncHandler(async (req, res) => {
  res.redirect(302, await service.getDownloadUrl({ user: req.user, id: parseId(req.params.id) }));
}));

export default router;
