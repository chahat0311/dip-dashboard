// C4 Tickets (US5) routes: controllers only check the role, call ticket.service.js and return JSON.
//   S5.1  rep uploads a ticket PDF per approved leg, then confirms what was read from it
//   S5.2  each ticket is cross-checked against the approved itinerary; committee / head verify or flag it
import express from 'express';
import { singleUpload, parseId } from '../../shared/http.js';
import { requireRole } from '../../shared/access.js';
import * as service from './ticket.service.js';

const router = express.Router();
const ALL_VIEWERS = requireRole('rep', 'committee', 'head');
const REVIEWERS = requireRole('committee', 'head');
const pdfUpload = singleUpload('file', service.MAX_TICKET_BYTES, 'Tickets can be up to 10 MB.');

// S5.1: upload (the PDF is read on the job queue) and confirm the parsed fields
router.post('/itineraries/:id/tickets', requireRole('rep'), pdfUpload, async (req, res) => {
  res.status(201).json(await service.uploadTicket({
    user: req.user, itineraryId: parseId(req.params.id), legId: req.body?.leg_id, file: req.file,
  }));
});
router.patch('/tickets/:id/fields', requireRole('rep'), async (req, res) => {
  res.json(await service.patchFields({ user: req.user, ticketId: parseId(req.params.id), body: req.body }));
});

// Reads: one itinerary's tickets with their checks (the rep's page polls this), and the committee table
router.get('/itineraries/:id/tickets', ALL_VIEWERS, async (req, res) => {
  res.json(await service.listForItinerary({ user: req.user, itineraryId: parseId(req.params.id) }));
});
router.get('/tickets', REVIEWERS, async (req, res) => {
  const { flagged, status, group_id: groupId, limit, cursor } = req.query;
  res.json(await service.listForReview({ user: req.user, flaggedOnly: flagged === 'true', status, groupId, limit, cursor }));
});
router.get('/tickets/:id/checks', ALL_VIEWERS, async (req, res) => {
  res.json(await service.getChecks({ user: req.user, ticketId: parseId(req.params.id) }));
});
router.get('/tickets/:id/file', ALL_VIEWERS, async (req, res) => {
  res.redirect(302, await service.getFileUrl({ user: req.user, ticketId: parseId(req.params.id) }));
});

// S5.2: the committee's decision
router.post('/tickets/:id/verify', REVIEWERS, async (req, res) => {
  res.json(await service.verifyTicket({ user: req.user, ticketId: parseId(req.params.id), note: req.body?.note }));
});
router.post('/tickets/:id/flag', REVIEWERS, async (req, res) => {
  res.json(await service.flagTicket({ user: req.user, ticketId: parseId(req.params.id), reason: req.body?.reason }));
});

export default router;
