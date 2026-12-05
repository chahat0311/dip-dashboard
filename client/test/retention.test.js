// S7.4 client tests: the Data retention page's wording and its API calls.
import { describe, expect, it } from 'vitest';
import { describePreview, describeRun } from '../src/retentionHelpers.js';
import { createApi } from '../src/api.js';

describe('describePreview (S7.4)', () => {
  it('says when there is nothing to delete', () => {
    expect(describePreview({ checkins: 0, photos: 0, in_season: false })).toBe('There are no geotags to delete right now.');
  });

  it('counts geotags and photos outside the season', () => {
    expect(describePreview({ checkins: 3, photos: 1, in_season: false }))
      .toBe('Purging now would permanently delete 3 geotags and 1 photo taken up to now.');
  });

  it('explains that this season is kept during February to April', () => {
    const text = describePreview({ checkins: 1, photos: 0, in_season: true, cutoff: '2027-01-31T18:30:00.000Z' });
    expect(text).toBe("Purging now would permanently delete 1 geotag taken before 01/02/2027, 12:00 AM (this season's geotags are kept until May).");
  });
});

describe('describeRun (S7.4)', () => {
  const base = { started_at: '2027-04-30T19:00:00.000Z', photos_deleted: 0, photos_failed: 0 };

  it('labels automatic and manual runs', () => {
    expect(describeRun({ ...base, trigger: 'scheduled', status: 'done', checkins_deleted: 40 }))
      .toEqual({ when: '01/05/2027, 12:30 AM', who: 'Automatic (May)', result: '40 geotags deleted', tone: 'ok' });
    expect(describeRun({ ...base, trigger: 'manual', started_by_name: 'Head of DIP', status: 'done', checkins_deleted: 1 }).who)
      .toBe('Head of DIP');
  });

  it('flags photos that could not be deleted and failed runs', () => {
    const partial = describeRun({ ...base, trigger: 'scheduled', status: 'done', checkins_deleted: 2, photos_deleted: 1, photos_failed: 1 });
    expect(partial.result).toBe('2 geotags deleted, 1 photo (1 photo could not be deleted)');
    expect(partial.tone).toBe('alert');
    const failed = describeRun({ ...base, trigger: 'manual', status: 'failed', error: 'timeout', checkins_deleted: 0 });
    expect(failed).toMatchObject({ result: 'Failed: timeout. Nothing was deleted.', tone: 'alert' });
  });
});

describe('retention API calls (S7.4)', () => {
  it('uses the A3 /ops/retention paths and sends the session cookie', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push([url, init.method, init.credentials]);
      return { ok: true, status: 200, json: async () => ({}) };
    };
    const api = createApi(fetchImpl, 'http://api.test/api/v1');
    await api.retentionRuns();
    await api.geotagPurgePreview();
    await api.purgeGeotagsNow();
    expect(calls).toEqual([
      ['http://api.test/api/v1/ops/retention', 'GET', 'include'],
      ['http://api.test/api/v1/ops/retention/geotags/preview', 'GET', 'include'],
      ['http://api.test/api/v1/ops/retention/geotags', 'POST', 'include'],
    ]);
  });
});
