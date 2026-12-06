// C8 Past projects (US3). Read: every signed-in role. Write (add, edit, delete, import a spreadsheet): head only.
import express from 'express';
import { singleUpload, parseId } from '../../shared/http.js';
import { requireRole } from '../../shared/access.js';
import * as service from './past-project.service.js';

const router = express.Router();
const READERS = requireRole('rep', 'committee', 'head');
const WRITERS = requireRole('head');
const fileUpload = singleUpload('file', service.MAX_UPLOAD_BYTES, 'Files can be up to 5 MB.');

router.get('/past-projects', READERS, async (req, res) => {
  const { year, group, theme, sort, limit, cursor } = req.query;
  res.json(await service.listProjects({ year, group, theme, sort, limit, cursor }));
});
// Fixed paths come before "/:id" so the id route never swallows them.
router.get('/past-projects/filters', READERS, async (_req, res) => {
  res.json(await service.getFilters());
});
// ?dry_run=true reports what would change and saves nothing (the preview step in the UI).
router.post('/past-projects/import', WRITERS, fileUpload, async (req, res) => {
  res.json(await service.importProjects({ file: req.file, dryRun: req.query.dry_run === 'true' }));
});
router.post('/past-projects', WRITERS, async (req, res) => {
  res.status(201).json(await service.createProject(req.body ?? {}));
});
router.patch('/past-projects/:id', WRITERS, async (req, res) => {
  res.json(await service.updateProject(parseId(req.params.id), req.body ?? {}));
});
router.delete('/past-projects/:id', WRITERS, async (req, res) => {
  await service.deleteProject(parseId(req.params.id));
  res.sendStatus(204);
});

export default router;
