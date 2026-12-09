// FILE: server/test/geotags.test.js  (run by `npm test`) - tests controllers/geotags.js validation.

// Geotag rules: a photo must have a real location and a time that is not in the future or too old,
// and "today" is counted in India time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanGeotag, todayIST } from '../src/controllers/geotags.js';

const NOW = new Date('2027-01-14T06:00:00Z'); // 11:30 IST

test('a geotag with a location and a recent time is accepted', () => {
  const { geotag, error } = cleanGeotag({ lat: '26.9124', lon: '75.7873', accuracy: '12.4', taken_at: '2027-01-14T05:30:00Z', place_label: ' Amer Fort ' }, NOW);
  assert.equal(error, undefined);
  assert.deepEqual(geotag, { lat: 26.9124, lon: 75.7873, takenAt: '2027-01-14T05:30:00.000Z', place: 'Amer Fort', accuracy: 12 });
});

test('a geotag without a location, from the future or older than two days is refused', () => {
  assert.match(cleanGeotag({ lon: '75' }, NOW).error, /needs a location/);
  assert.match(cleanGeotag({ lat: '95', lon: '75' }, NOW).error, /needs a location/);
  assert.match(cleanGeotag({ lat: '26', lon: '75', taken_at: '2027-01-14T07:00:00Z' }, NOW).error, /future/);
  assert.match(cleanGeotag({ lat: '26', lon: '75', taken_at: '2027-01-11T06:00:00Z' }, NOW).error, /last two days/);
});

test('today is the India date, not the UTC date', () => {
  assert.equal(todayIST(new Date('2027-01-14T19:00:00Z')), '2027-01-15'); // 00:30 IST on the 15th
  assert.equal(todayIST(new Date('2027-01-14T18:00:00Z')), '2027-01-14'); // 23:30 IST on the 14th
});
