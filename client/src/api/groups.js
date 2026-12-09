// FILE: client/src/api/groups.js  (API calls for groups, review decisions, places, daily plan, PDF reading,
// travel summary, trip mode, geotags, check-ins and delays)
// Each line maps one function to one server route; the server file is named next to each block.

import { api } from './http.js';

// Groups + group detail -> server/src/controllers/groups.js
// Edit requests -> controllers/editRequests.js; itinerary decision -> controllers/reviewController.js
export const listGroups = () => api.get('/groups');
export const getGroup = (id) => api.get(`/groups/${id}`);
export const requestEdit = (itineraryId, reason) => api.post(`/itineraries/${itineraryId}/edit-requests`, { reason });
export const decideEditRequest = (requestId, decision) => api.post(`/edit-requests/${requestId}/decision`, { decision });
/** decision: 'approve' | 'request_changes' (a comment is required for request_changes). */
export const decideItinerary = (itineraryId, decision, body) => api.post(`/itineraries/${itineraryId}/decision`, { decision, body });

// Server: controllers/constraints.js. In the UI a constraint is called a "restriction" on the Places page.
// Places (travel restrictions, S6.1 API)
export const listRestrictions = (all = false) => api.get(all ? '/constraints' : '/constraints?active=true');
export const addRestriction = (body) => api.post('/constraints', body);
export const editRestriction = (id, body) => api.patch(`/constraints/${id}`, body);
export const liftRestriction = (id) => api.post(`/constraints/${id}/withdraw`, { reason: 'Allowed again from the Places page' });
export const restrictionLog = (id) => api.get(`/constraints/${id}/log`);
export const restrictionImpacts = (id) => api.get(`/constraints/${id}/impacts`);

// Server: controllers/dailyPlan.js, controllers/pdfRead.js and controllers/travelSummary.js.
// Uploads go as multipart FormData (field "file").
// Itinerary part 3 (day-by-day plan) and "read from PDF"
export const getDailyPlan = (groupId) => api.get(`/groups/${groupId}/daily-plan`);
export const saveDailyPlan = (groupId, days) => api.put(`/groups/${groupId}/daily-plan`, { days });
export function readPdf(kind, file) {
  const form = new FormData();
  form.append('file', file);
  return api.upload(`/pdf-read/${kind}`, form);
}
export const getTravelSummary = () => api.get('/travel-summary');

// Server: controllers/geotags.js (trip mode, geotags) and controllers/tracking.js (check-ins, delays).
// Trip mode, geotags (photo with coordinates and time), check-ins and delays (US1)
export const getTripMode = () => api.get('/trip-mode');
export const setTripMode = (on) => api.put('/trip-mode', { on });
export const listGeotags = (groupId, date) => api.get(`/groups/${groupId}/geotags${date ? `?date=${date}` : ''}`);
export function uploadGeotag(groupId, photo, { lat, lon, accuracy, takenAt, place }) {
  const form = new FormData();
  form.append('photo', photo, 'geotag.jpg');
  form.append('lat', String(lat));
  form.append('lon', String(lon));
  if (accuracy != null) form.append('accuracy', String(accuracy));
  form.append('taken_at', takenAt);
  if (place) form.append('place_label', place);
  return api.upload(`/groups/${groupId}/geotags`, form);
}
export const postCheckin = (groupId, body) => api.post(`/groups/${groupId}/checkins`, body);
export const postDelay = (groupId, body) => api.post(`/groups/${groupId}/delays`, body);
