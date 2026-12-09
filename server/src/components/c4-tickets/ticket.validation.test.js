// FILE: c4-tickets/ticket.validation.test.js  (tests, run by `npm test` in server/)
// Checks the ticket cross-check rules (ticket.validation.js) and the text parser (ticket.parser.js)
// with plain objects and sample ticket text. No database needed.

// Run: npm test   (node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTicket, nextReviewStatus, stationsMatch } from './ticket.validation.js';
import { parseTicketText } from './ticket.parser.js';

const legs = [
  { id: 1, seq: 1, train_no: '12991', from_station: 'Pune Jn', to_station: 'Jaipur Jn',
    depart_at: new Date('2027-01-12T21:35:00+05:30'), arrive_at: new Date('2027-01-13T17:10:00+05:30') },
  { id: 2, seq: 2, train_no: '12413', from_station: 'Jaipur Jn', to_station: 'Delhi Sarai Rohilla',
    depart_at: new Date('2027-01-13T17:45:00+05:30'), arrive_at: new Date('2027-01-13T22:00:00+05:30') },
];
const good = { train_no: '12991', date: '2027-01-12', time: '21:35', from_station: 'PUNE JN (PUNE)', to_station: 'JAIPUR JN (JP)' };
const red = (checks) => checks.filter((c) => c.flag_level === 'red').map((c) => c.rule_code);

test('matching ticket: nothing red except the short 35-min layover when min transit is 45', () => {
  assert.deepEqual(red(evaluateTicket({ fields: good, legId: 1, legs, minTransitMinutes: 30 }).checks), []);
  assert.deepEqual(red(evaluateTicket({ fields: good, legId: 1, legs, minTransitMinutes: 45 }).checks), ['LAYOVER_MIN']);
});

test('wrong date and station are flagged', () => {
  const bad = { ...good, date: '2027-01-13', to_station: 'AJMER JN' };
  assert.deepEqual(red(evaluateTicket({ fields: bad, legId: 1, legs, minTransitMinutes: 30 }).checks), ['DATE_MATCH', 'TO_STATION_MATCH']);
});

test('arrival after next departure is flagged even when the gap would be "long"', () => {
  const late = [legs[0], { ...legs[1], depart_at: new Date('2027-01-13T16:00:00+05:30') }];
  assert.ok(red(evaluateTicket({ fields: good, legId: 1, legs: late, minTransitMinutes: 30 }).checks).includes('CONNECTION_ORDER'));
});

test('no matching leg -> LEG_MATCH', () => {
  const r = evaluateTicket({ fields: { ...good, train_no: '99999' }, legId: null, legs, minTransitMinutes: 30 });
  assert.deepEqual(red(r.checks), ['LEG_MATCH']);
});

test('station matching', () => {
  assert.ok(stationsMatch('Pune Jn', 'PUNE JN (PUNE)'));
  assert.ok(!stationsMatch('Delhi', 'New Delhi'));
});

test('parser reads an IRCTC-style text block', () => {
  const { fields, missing } = parseTicketText(
    'Train No./Name: 12991 / UDAIPUR EXP\nDate of Journey: 12-Jan-2027\nDeparture*: 21:35\nFrom: PUNE JN (PUNE)\nTo: JAIPUR JN (JP)\nClass: SL',
  );
  assert.deepEqual(missing, []);
  assert.deepEqual(fields, good);
});

test('parser reports missing fields instead of guessing', () => {
  assert.ok(parseTicketText('Some unrelated PDF text').missing.length === 5);
});

test('a ticket uploaded under the wrong leg says which leg it belongs to', () => {
  const legs = [
    { id: 1, train_no: '12779', from_station: 'Pune Jn', to_station: 'Madgaon Jn', depart_at: '2025-02-20T01:40:00Z', arrive_at: '2025-02-20T13:15:00Z' },
    { id: 2, train_no: '22653', from_station: 'Madgaon Jn', to_station: 'Vasai Road', depart_at: '2025-03-01T08:00:00Z', arrive_at: '2025-03-01T19:20:00Z' },
  ];
  const fields = { train_no: '22653', date: '2025-03-01', time: '13:30', from_station: 'MADGAON (MAO)', to_station: 'VASAI ROAD (BSR)' };
  const wrong = evaluateTicket({ fields, legId: 1, legs, minTransitMinutes: 30 });
  assert.equal(wrong.checks[0].rule_code, 'LEG_MATCH');
  assert.match(wrong.checks[0].found, /Leg 2: Madgaon Jn to Vasai Road/);
  const right = evaluateTicket({ fields, legId: 2, legs, minTransitMinutes: 30 });
  assert.ok(!right.checks.some((c) => c.rule_code === 'LEG_MATCH'));
});

test('an approved ticket stays approved when its checks re-run; others flag and un-flag', () => {
  assert.equal(nextReviewStatus('verified', true), 'verified');
  assert.equal(nextReviewStatus('unreviewed', true), 'flagged');
  assert.equal(nextReviewStatus('flagged', false), 'unreviewed');
  assert.equal(nextReviewStatus('unreviewed', false), 'unreviewed');
});
