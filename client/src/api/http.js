// FILE: client/src/api/http.js  (shared fetch wrapper used by the newer feature API files)
// Used by: api/tickets.js, api/exports.js, api/groups.js, api/pastProjects.js and some pages directly.
// Requests go to the same site under /api/v1 (Netlify / the Vite dev server pass them on to the Express API).

// Thin API client (same as the Sprint 5b file plus api.delete) (A3 section 4): adds the CSRF header, parses the {error:{code,message,fields}} shape,
// and announces an expired session. Reuse your existing client if you have one - only the function
// names used by api/tickets.js and api/exports.js matter.
const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? body?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields ?? {};
  }
}

// Cached GET /me (one request shared by every caller). Cleared again if it fails.
let mePromise = null;
export function getMe(force = false) {
  if (!mePromise || force) {
    mePromise = request('GET', '/me').then((me) => ({ ...me, csrf: me.csrf_token ?? me.csrfToken }));
    mePromise.catch(() => { mePromise = null; });
  }
  return mePromise;
}

// One request: JSON or FormData body, cookie sent, 401 -> 'dip:session-expired' event (App.jsx shows login),
// non-2xx -> ApiError with the server's message.
async function request(method, path, { json, form, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (method !== 'GET') headers['X-CSRF-Token'] = (await getMe()).csrf;
  let body;
  if (form) body = form;
  else if (json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(json);
  }
  const res = await fetch(BASE + path, { method, headers, body, credentials: 'same-origin', signal });
  if (res.status === 401) window.dispatchEvent(new CustomEvent('dip:session-expired'));
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

// Short helpers by HTTP method. apiUrl() builds a link for things the browser opens directly (e.g. a PDF).
export const api = {
  get: (path, opts) => request('GET', path, opts),
  post: (path, json) => request('POST', path, { json }),
  patch: (path, json) => request('PATCH', path, { json }),
  put: (path, json) => request('PUT', path, { json }),
  delete: (path) => request('DELETE', path),
  upload: (path, form) => request('POST', path, { form }),
};
export const apiUrl = (path) => BASE + path;
