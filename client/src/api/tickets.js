import { api, apiUrl } from './http.js';

export const listItineraryTickets = (itineraryId) => api.get(`/itineraries/${itineraryId}/tickets`);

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

export function listReviewTickets({ flaggedOnly, cursor, limit = 50 } = {}) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (flaggedOnly) qs.set('flagged', 'true');
  if (cursor) qs.set('cursor', cursor);
  return api.get(`/tickets?${qs}`);
}
