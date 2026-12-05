import { api } from './http.js';

export const listGroups = () => api.get('/groups');
export const getGroup = (id) => api.get(`/groups/${id}`);
export const requestEdit = (itineraryId, reason) => api.post(`/itineraries/${itineraryId}/edit-requests`, { reason });
export const decideEditRequest = (requestId, decision) => api.post(`/edit-requests/${requestId}/decision`, { decision });
/** decision: 'approve' | 'request_changes' (a comment is required for request_changes). */
export const decideItinerary = (itineraryId, decision, body) => api.post(`/itineraries/${itineraryId}/decision`, { decision, body });

// Places (travel restrictions, S6.1 API)
export const listRestrictions = () => api.get('/constraints?active=true');
export const addRestriction = (body) => api.post('/constraints', body);
export const liftRestriction = (id) => api.post(`/constraints/${id}/withdraw`, { reason: 'Allowed again from the Places page' });

// Itinerary part 3 (day-by-day plan) and "read from PDF"
export const getDailyPlan = (groupId) => api.get(`/groups/${groupId}/daily-plan`);
export const saveDailyPlan = (groupId, days) => api.put(`/groups/${groupId}/daily-plan`, { days });
export function readPdf(kind, file) {
  const form = new FormData();
  form.append('file', file);
  return api.upload(`/pdf-read/${kind}`, form);
}
export const getWardenSummary = () => api.get('/warden/summary');
