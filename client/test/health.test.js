// FILE: client/test/health.test.js  (run by `npm test` in client/, Vitest) - tests src/health.js.

import { describe, expect, it } from 'vitest';
import { apiBaseUrl, describeHealth, fetchHealth } from '../src/health.js';

describe('health helpers', () => {
  it('strips trailing slashes from the API URL', () => {
    expect(apiBaseUrl('https://api.example.test/')).toBe('https://api.example.test');
  });

  it('uses the same site in a production build with no API URL, and the local API in development', () => {
    expect(apiBaseUrl('', false)).toBe('');
    expect(apiBaseUrl('', true)).toBe('http://localhost:3000');
  });

  it('calls /health on the configured API and returns the body', async () => {
    const fakeFetch = async (url) => {
      expect(url).toBe('https://api.example.test/health');
      return { status: 200, json: async () => ({ status: 'ok', db: 'ok' }) };
    };
    const result = await fetchHealth(fakeFetch, 'https://api.example.test');
    expect(describeHealth(result)).toEqual({ tone: 'good', label: 'API and database OK' });
  });

  it('reports a database outage', () => {
    expect(describeHealth({ httpStatus: 503, status: 'error', db: 'unreachable' }).tone).toBe('bad');
  });
});
