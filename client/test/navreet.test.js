import { describe, expect, it } from 'vitest';
import {
  emptyLeg, failedCheckMap, fieldErrorMap, fromSaved, isoToLocal, localToIso, toPayload,
} from '../src/features/itinerary/itineraryHelpers.js';
import { accountErrorMessage } from '../src/features/auth/accountErrors.js';
import { formatDateTimeIST } from '../src/shared/format.js';
import { createApi } from '../src/shared/api.js';

describe('itinerary form helpers (S4.1)', () => {
  it('starts a new leg where the previous one ended', () => {
    const leg = emptyLeg({ to_state: 'Rajasthan', to_city: 'Jaipur', to_station: 'Jaipur Jn' });
    expect(leg).toMatchObject({ from_state: 'Rajasthan', from_city: 'Jaipur', from_station: 'Jaipur Jn', to_city: '' });
  });

  it('sends times as India time and reads them back the same', () => {
    expect(localToIso('2027-01-12T21:35')).toBe('2027-01-12T21:35:00+05:30');
    expect(isoToLocal('2027-01-12T16:05:00.000Z')).toBe('2027-01-12T21:35');
    expect(isoToLocal(localToIso('2027-01-12T00:15'))).toBe('2027-01-12T00:15');
  });

  it('builds the request body and drops the train number for non-train legs', () => {
    const [leg] = toPayload([{ ...emptyLeg(), from_state: ' Goa ', mode: 'bus', train_no: '12345', depart_at: '2027-01-12T10:00' }]);
    expect(leg.from_state).toBe('Goa');
    expect(leg.train_no).toBe('');
    expect(leg.depart_at).toBe('2027-01-12T10:00:00+05:30');
  });

  it('turns saved legs back into form values', () => {
    const [leg] = fromSaved([{ from_city: 'Pune', mode: 'train', train_no: '12991', depart_at: '2027-01-12T16:05:00Z' }]);
    expect(leg).toMatchObject({ from_city: 'Pune', from_station: '', depart_at: '2027-01-12T21:35' });
  });

  it('maps server errors and failed checks onto leg fields', () => {
    expect(fieldErrorMap([{ leg: 2, field: 'to_city', message: 'To city is required.' }]))
      .toEqual({ '2.to_city': 'To city is required.' });
    expect(failedCheckMap([
      { passed: false, leg_seq: 2, field: 'from_city', reason: 'Leg 2: From city is Udaipur' },
      { passed: true, leg_seq: null, field: null, reason: 'ok' },
    ])).toEqual({ '2.from_city': 'Leg 2: From city is Udaipur' });
  });

  it('formats dates as dd/mm/yyyy with 12-hour time (A2)', () => {
    expect(formatDateTimeIST('2027-01-12T16:05:00Z')).toBe('12/01/2027, 09:35 PM');
  });
});

describe('account error (S7.1)', () => {
  it('explains a non-roster account, and falls back to that for unknown reasons', () => {
    expect(accountErrorMessage('not_on_roster')).toMatch(/not on the DIP roster/);
    expect(accountErrorMessage('something-else')).toMatch(/not on the DIP roster/);
  });
});

describe('api client', () => {
  it('sends the session cookie and surfaces field errors', async () => {
    const calls = [];
    const fakeFetch = async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: false, status: 422,
        json: async () => ({ error: { code: 'validation', message: 'Please fix', fields: [{ leg: 1, field: 'to_city' }] } }),
      };
    };
    const api = createApi(fakeFetch, 'https://api.example.test/api/v1');
    await expect(api.post('/groups/3/itineraries', { legs: [] })).rejects.toMatchObject({ status: 422, fields: [{ leg: 1, field: 'to_city' }] });
    expect(calls[0].url).toBe('https://api.example.test/api/v1/groups/3/itineraries');
    expect(calls[0].opts.credentials).toBe('include');
  });
});
