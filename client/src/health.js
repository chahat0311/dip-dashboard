// FILE: client/src/health.js
// What it does: works out the API address (VITE_API_URL) and powers the /health status page in App.jsx.
// apiBaseUrl() is also used by api.js and api/notifications.js. Tested in client/test/health.test.js.

// Thin helpers for the walking-skeleton health page. Kept free of React so they are easy to unit test.

// The API's address. In a production build with no VITE_API_URL it is '' (same site): the host (Netlify)
// passes /api/* and /health through to the API, so cookies stay first-party and every page uses one address.
// In development it falls back to the local API.
export function apiBaseUrl(raw = import.meta.env.VITE_API_URL, dev = import.meta.env.DEV) {
  return (raw || (dev ? 'http://localhost:3000' : '')).replace(/\/+$/, '');
}

export async function fetchHealth(fetchImpl = fetch, base = apiBaseUrl()) {
  const res = await fetchImpl(`${base}/health`);
  const body = await res.json().catch(() => ({}));
  return { httpStatus: res.status, ...body };
}

// Turn a health response (or a network error) into what the page shows.
export function describeHealth(result) {
  if (!result) return { tone: 'pending', label: 'Checking…' };
  if (result.error) return { tone: 'bad', label: 'API unreachable' };
  if (result.status === 'ok' && result.db === 'ok') return { tone: 'good', label: 'API and database OK' };
  return { tone: 'bad', label: 'API up, database unreachable' };
}
