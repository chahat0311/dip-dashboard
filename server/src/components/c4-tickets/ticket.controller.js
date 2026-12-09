// FILE: c4-tickets/ticket.controller.js  (feature: train/bus/flight tickets - HTTP routes)
// Mounted at /api/v1 through routes/sprint5b.js. Each handler checks role, calls ticket.service.js, returns JSON.
// Callers on the client: client/src/api/tickets.js, used by pages/rep/TicketsPage.jsx (rep uploads)
// and pages/committee/TicketVerificationPage.jsx + TicketDetailDrawer.jsx (committee/head review).
// Routes:
//   POST  /itineraries/:id/tickets   rep uploads one PDF for a leg (multipart field "file", body leg_id)
//   PATCH /tickets/:id/fields        rep corrects the fields read from the PDF
//   GET   /itineraries/:id/tickets   tickets + checks for one itinerary
//   GET   /tickets                   committee/head review table with filters and paging
//   GET   /tickets/:id/checks        the check rows for one ticket
//   GET   /tickets/:id/file          redirect to a short-lived signed URL of the PDF
//   POST  /tickets/:id/verify|flag   committee/head approve or reject a ticket

// Thin Express handlers for C4 (A3 4.3: controllers check role, call the service, return JSON).
// Mount:  app.use('/api/v1', ticketRoutes);   (after your session + CSRF middleware)
import express from 'express';
import multer from 'multer';
import { asyncHandler, HttpError, parseId } from '../../lib/httpError.js';
import { requireRole } from '../../middleware/requireRole.js';
import * as service from './ticket.service.js';

const router = express.Router();

// multer keeps the uploaded PDF in memory (max size from the service, one file).
// Upload errors are turned into our JSON errors: 413 too large, 422 anything else.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: service.MAX_TICKET_BYTES, files: 1 } });
const singlePdf = (req, res, next) =>
  upload.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, 'FILE_TOO_LARGE', 'Tickets can be up to 10 MB.'));
    return next(new HttpError(422, 'VALIDATION', 'Could not read the upload.', { file: err.message }));
  });

// Role groups used by the routes below.
const ALL_VIEWERS = requireRole('rep', 'committee', 'head');
const REVIEWERS = requireRole('committee', 'head');

// S5.1 - Rep uploads a ticket for an Approved itinerary
router.post('/itineraries/:id/tickets', requireRole('rep'), singlePdf, asyncHandler(async (req, res) => {
  const ticket = await service.uploadTicket({
    user: req.user,
    itineraryId: parseId(req.params.id),
    legId: req.body?.leg_id,
    file: req.file,
  });
  res.status(201).json(ticket);
}));

// S5.1 - Rep confirms / edits the parsed fields
router.patch('/tickets/:id/fields', requireRole('rep'), asyncHandler(async (req, res) => {
  res.json(await service.patchFields({ user: req.user, ticketId: parseId(req.params.id), body: req.body }));
}));

// S5.1 / S5.2 - tickets with their checks (client polls every 2 s until parsing finishes)
router.get('/itineraries/:id/tickets', ALL_VIEWERS, asyncHandler(async (req, res) => {
  res.json(await service.listForItinerary({ user: req.user, itineraryId: parseId(req.params.id) }));
}));

// MEN-08 table (addition to A3 section 5.6)
router.get('/tickets', REVIEWERS, asyncHandler(async (req, res) => {
  res.json(await service.listForReview({
    user: req.user,
    flaggedOnly: req.query.flagged === 'true',
    status: req.query.status,
    groupId: req.query.group_id,
    limit: req.query.limit,
    cursor: req.query.cursor,
  }));
}));

router.get('/tickets/:id/checks', ALL_VIEWERS, asyncHandler(async (req, res) => {
  res.json(await service.getChecks({ user: req.user, ticketId: parseId(req.params.id) }));
}));

router.get('/tickets/:id/file', ALL_VIEWERS, asyncHandler(async (req, res) => {
  res.redirect(302, await service.getFileUrl({ user: req.user, ticketId: parseId(req.params.id) }));
}));

// S5.2 - verify / flag
router.post('/tickets/:id/verify', REVIEWERS, asyncHandler(async (req, res) => {
  res.json(await service.verifyTicket({ user: req.user, ticketId: parseId(req.params.id), note: req.body?.note }));
}));

router.post('/tickets/:id/flag', REVIEWERS, asyncHandler(async (req, res) => {
  res.json(await service.flagTicket({ user: req.user, ticketId: parseId(req.params.id), reason: req.body?.reason }));
}));

export default router;
