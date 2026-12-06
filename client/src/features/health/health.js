// T2 walking skeleton helpers: call the API's /health and describe the answer. Free of React so they are easy to test.
import { apiBaseUrl } from '../../shared/api.js';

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
