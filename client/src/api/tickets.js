// FILE: client/src/api/tickets.js  (API calls for tickets)
// Server: server/src/components/c4-tickets/ticket.controller.js.
// Used by: rep side pages/rep/TicketsPage.jsx (+ components/tickets/*), committee side
// pages/committee/TicketVerificationPage.jsx and TicketDetailDrawer.jsx.

import { api, apiUrl } from './http.js';

export const listItineraryTickets = (itineraryId) => api.get(`/itineraries/${itineraryId}/tickets`);

// The PDF goes as multipart form data, with the leg it belongs to.
export function uploadTicket(itineraryId, file, legId) {
  const form = new FormData();
  form.append('file', file);
  if (legId) form.append('leg_id', String(legId));
  return api.upload(`/itineraries/${itineraryId}/tickets`, form);
}

export const confirmFields = (ticketId, fields) => api.patch(`/tickets/${ticketId}/fields`, fields);
export const getChecks = (ticketId) => api.get(`/tickets/${ticketId}/checks`);
export const verifyTicket = (ticketId, note) => api.post(`/tickets/${ticketId}/verify`, { note: note || undefined });
export const flagTicket = (ticketId, reason) => api.post(`/tickets/${ticketId}/flag`, { reason });
export const ticketFileUrl = (ticketId) => apiUrl(`/tickets/${ticketId}/file`);

/** status: awaiting | approved | needs_change | unapproved | not_submitted (empty = all tickets). groupId: one group only. */
export function listReviewTickets({ status, groupId, cursor, limit = 50 } = {}) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (status) qs.set('status', status);
  if (groupId) qs.set('group_id', groupId);
  if (cursor) qs.set('cursor', cursor);
  return api.get(`/tickets?${qs}`);
}
