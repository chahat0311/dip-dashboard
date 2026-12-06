// The one API client every feature uses. The session lives in an HttpOnly cookie, so every call sends credentials.
// Errors come back as {"error": {"code", "message", "fields"}} and are thrown as ApiError.
// A 401 tells App.jsx the session has expired, so it can show the sign-in page again.

// The API's address. In a production build with no VITE_API_URL it is '' (same site): Netlify passes /api/* and
// /health through to the API, so cookies stay first-party. In development it falls back to the local API.
export function apiBaseUrl(raw = import.meta.env.VITE_API_URL, dev = import.meta.env.DEV) {
  return (raw || (dev ? 'http://localhost:3000' : '')).replace(/\/+$/, '');
}

export const SESSION_EXPIRED = 'dip:session-expired';

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error?.message ?? body?.message ?? `Request failed (${status})`);
    this.status = status;
    this.code = body?.error?.code;
    this.fields = body?.error?.fields ?? {};
  }
}

// fetchImpl and base are parameters so tests can pass a fake fetch.
export function createApi(fetchImpl = (...args) => fetch(...args), base = `${apiBaseUrl()}/api/v1`) {
  async function request(method, path, { json, form, signal } = {}) {
    const res = await fetchImpl(base + path, {
      method,
      credentials: 'include',
      headers: json !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: form ?? (json !== undefined ? JSON.stringify(json) : undefined),
      signal,
    });
    if (res.status === 401 && typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED));
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(res.status, data);
    return data;
  }

  return {
    get: (path, opts) => request('GET', path, opts),
    post: (path, json) => request('POST', path, { json }),
    put: (path, json) => request('PUT', path, { json }),
    patch: (path, json) => request('PATCH', path, { json }),
    delete: (path) => request('DELETE', path),
    upload: (path, form) => request('POST', path, { form }),   // multipart: a FormData body
    url: (path) => base + path,                                  // for links and iframes (cookie sent by the browser)
  };
}

export const api = createApi();

// Builds a multipart body from { field: value } (Blob/File values keep their name).
export function formData(fields) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value == null || value === '') continue;
    if (Array.isArray(value)) form.append(key, ...value);
    else form.append(key, value instanceof Blob ? value : String(value));
  }
  return form;
}
