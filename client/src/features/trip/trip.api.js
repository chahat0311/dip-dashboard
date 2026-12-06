// During the trip (US1): trip mode, geotag photos, check-ins, delays and the committee's map.
import { api, formData } from '../../shared/api.js';

export const getTripMode = () => api.get('/trip-mode');
export const setTripMode = (on) => api.put('/trip-mode', { on });
export const listGeotags = (groupId, date) => api.get(`/groups/${groupId}/geotags${date ? `?date=${date}` : ''}`);
export const uploadGeotag = (groupId, photo, { lat, lon, accuracy, takenAt, place }) => api.upload(`/groups/${groupId}/geotags`,
  formData({ photo: [photo, 'geotag.jpg'], lat, lon, accuracy, taken_at: takenAt, place_label: place }));
export const postCheckin = (groupId, body) => api.post(`/groups/${groupId}/checkins`, body);
export const postDelay = (groupId, body) => api.post(`/groups/${groupId}/delays`, body);
export const getTracking = (signal) => api.get('/tracking', { signal });
