// Ticket calls (US5): upload a PDF per leg, confirm its fields, read checks, and the committee's verify / flag.
import { api, formData } from '../../shared/api.js';

export const listItineraryTickets = (itineraryId) => api.get(`/itineraries/${itineraryId}/tickets`);
export const uploadTicket = (itineraryId, file, legId) => api.upload(`/itineraries/${itineraryId}/tickets`, formData({ file, leg_id: legId }));
export const confirmFields = (ticketId, fields) => api.patch(`/tickets/${ticketId}/fields`, fields);
export const getChecks = (ticketId) => api.get(`/tickets/${ticketId}/checks`);
export const verifyTicket = (ticketId, note) => api.post(`/tickets/${ticketId}/verify`, { note: note || undefined });
export const flagTicket = (ticketId, reason) => api.post(`/tickets/${ticketId}/flag`, { reason });
export const ticketFileUrl = (ticketId) => api.url(`/tickets/${ticketId}/file`);

/** status: awaiting | approved | needs_change | unapproved | not_submitted (empty = all). groupId: one group only. */
export function listReviewTickets({ status, groupId, cursor, limit = 50 } = {}) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (status) qs.set('status', status);
  if (groupId) qs.set('group_id', groupId);
  if (cursor) qs.set('cursor', cursor);
  return api.get(`/tickets?${qs}`);
}
