// Itinerary calls (US4): versions, one version with legs / stays / auto-check results, submit, the daily plan,
// and "read from PDF" to fill the form.
import { api, formData } from '../../shared/api.js';

export const listItineraries = (groupId) => api.get(`/groups/${groupId}/itineraries`);
export const getItinerary = (id) => api.get(`/itineraries/${id}`);
export const submitItinerary = (groupId, legs, stays = []) => api.post(`/groups/${groupId}/itineraries`, { legs, stays });
export const getDailyPlan = (groupId) => api.get(`/groups/${groupId}/daily-plan`);
export const saveDailyPlan = (groupId, days) => api.put(`/groups/${groupId}/daily-plan`, { days });
/** kind: travel | stay | daily. Returns { fields } read from the PDF; nothing is saved. */
export const readPdf = (kind, file) => api.upload(`/pdf-read/${kind}`, formData({ file }));
