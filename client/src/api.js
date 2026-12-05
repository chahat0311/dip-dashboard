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
  async function call(path, { method = 'GET', body } = {}) {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      credentials: 'include',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  return {
    googleStartUrl: `${base}/auth/google/start`,
    authConfig: () => call('/auth/config'),
    me: () => call('/me'),
    devLogin: (email) => call('/auth/dev-login', { method: 'POST', body: { email } }),
    logout: () => call('/auth/logout', { method: 'POST' }),
    listItineraries: (groupId) => call(`/groups/${groupId}/itineraries`),
    getItinerary: (id) => call(`/itineraries/${id}`),
    submitItinerary: (groupId, legs, stays = []) => call(`/groups/${groupId}/itineraries`, { method: 'POST', body: { legs, stays } }),
    // S7.4 geotag retention (Head only)
    retentionRuns: () => call('/ops/retention'),
    geotagPurgePreview: () => call('/ops/retention/geotags/preview'),
    purgeGeotagsNow: () => call('/ops/retention/geotags', { method: 'POST', body: {} }),
  };
}

export const api = createApi();
