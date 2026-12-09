// FILE: client/src/api.js  (older API helper used by sign-in and the Itinerary page)
// Calls the Express API under <VITE_API_URL>/api/v1 with the session cookie (credentials: 'include').
// Server side: authController.js (/auth/*, /me) and itineraryController.js (/groups/:id/itineraries, /itineraries/:id).
// Newer feature code uses client/src/api/http.js instead; both behave the same way.

// Calls to the Express API. The session lives in an HttpOnly cookie, so every call sends credentials.
import { apiBaseUrl } from './health.js';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields || [];
  }
}

export function createApi(fetchImpl = (...args) => fetch(...args), base = `${apiBaseUrl()}/api/v1`) {
  // One request: send JSON, raise a 'dip:session-expired' event on 401 (App.jsx listens and shows the login page),
  // return parsed JSON, or throw ApiError with the server's message and field errors.
  async function call(path, { method = 'GET', body } = {}) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event('dip:session-expired'));
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  // The endpoints this helper exposes.
  return {
    googleStartUrl: `${base}/auth/google/start`,
    authConfig: () => call('/auth/config'),
    me: () => call('/me'),
    devLogin: (email) => call('/auth/dev-login', { method: 'POST', body: { email } }),
    logout: () => call('/auth/logout', { method: 'POST' }),
    listItineraries: (groupId) => call(`/groups/${groupId}/itineraries`),
    getItinerary: (id) => call(`/itineraries/${id}`),
    submitItinerary: (groupId, legs, stays = []) => call(`/groups/${groupId}/itineraries`, { method: 'POST', body: { legs, stays } }),
  };
}

export const api = createApi();
