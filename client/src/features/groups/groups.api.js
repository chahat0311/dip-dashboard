// Groups pages: the group list (committee / head), one group in full, and the committee's decisions on it.
import { api } from '../../shared/api.js';

export const listGroups = () => api.get('/groups');
export const getGroup = (id) => api.get(`/groups/${id}`);
/** decision: 'approve' | 'request_changes' (a comment is required for request_changes). */
export const decideItinerary = (itineraryId, decision, body) => api.post(`/itineraries/${itineraryId}/decision`, { decision, body });
export const requestEdit = (itineraryId, reason) => api.post(`/itineraries/${itineraryId}/edit-requests`, { reason });
export const decideEditRequest = (requestId, decision) => api.post(`/edit-requests/${requestId}/decision`, { decision });
