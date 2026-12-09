// FILE: c8-past-projects/past-project.controller.js  (feature: past projects - HTTP routes)
// Mounted at /api/v1 via routes/pastProjects.js. Client: client/src/api/pastProjects.js used by
// client/src/pages/past-projects/PastProjectsPage.jsx, ProjectDialog.jsx and ImportPanel.jsx.
// Routes:
//   GET    /past-projects           list with filters (year, group, theme), sort and paging
//   GET    /past-projects/filters   values for the filter dropdowns
//   POST   /past-projects/import    head uploads .xlsx/.csv (?dry_run=true = preview counts only)
//   POST   /past-projects           head adds one project
//   PATCH  /past-projects/:id       head edits one
//   DELETE /past-projects/:id       head deletes one

// Mount:  app.use('/api/v1', pastProjectRoutes);   (after your session + CSRF middleware)
// Read: every signed-in role. Write (add, edit, delete, import): head only (A3 5.4).
import express from 'express';
import multer from 'multer';
import { asyncHandler, HttpError, parseId } from '../../lib/httpError.js';
import { requireRole } from '../../middleware/requireRole.js';
import * as service from './past-project.service.js';

const router = express.Router();
const READERS = requireRole('rep', 'committee', 'head');
const WRITERS = requireRole('head');

// Uploaded spreadsheet kept in memory (max 5 MB, one file); upload errors become JSON errors.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: service.MAX_UPLOAD_BYTES, files: 1 } });
const singleFile = (req, res, next) =>
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'FILE_TOO_LARGE', 'Files can be up to 5 MB.'));
    return next(new HttpError(422, 'VALIDATION', 'Could not read the upload.', { file: err.message }));
  });

router.get('/past-projects', READERS, asyncHandler(async (req, res) => {
  const { year, group, theme, sort, limit, cursor } = req.query;
  res.json(await service.listProjects({ year, group, theme, sort, limit, cursor }));
}));

// fixed paths first, so ":id" never swallows them
router.get('/past-projects/filters', READERS, asyncHandler(async (_req, res) => {
  res.json(await service.getFilters());
}));

router.post('/past-projects/import', WRITERS, singleFile, asyncHandler(async (req, res) => {
  res.json(await service.importProjects({ file: req.file, dryRun: req.query.dry_run === 'true' }));
}));

router.post('/past-projects', WRITERS, asyncHandler(async (req, res) => {
  res.status(201).json(await service.createProject(req.body ?? {}));
}));

router.patch('/past-projects/:id', WRITERS, asyncHandler(async (req, res) => {
  res.json(await service.updateProject(parseId(req.params.id), req.body ?? {}));
}));

router.delete('/past-projects/:id', WRITERS, asyncHandler(async (req, res) => {
  await service.deleteProject(parseId(req.params.id));
  res.sendStatus(204);
}));

export default router;
