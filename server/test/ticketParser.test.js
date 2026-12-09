// FILE: server/test/ticketParser.test.js  (run by `npm test`) - tests c4-tickets/ticket.parser.js on IRCTC ticket text.

// IRCTC e-tickets (ERS) print the station labels on one line and the stations on the next.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTicketText } from '../src/components/c4-tickets/ticket.parser.js';

const ERS = [
  'Electronic Reservation Slip (ERS) -Normal User',
  'Booked from To',
  'MADGAON (MAO) MADGAON (MAO) VASAI ROAD (BSR)',
  'Start Date* 01-Mar-2025 Departure* N.A. Arrival* N.A.',
  'PNR Train No./Name Class',
  '4300000000 22653/TVC NZM SF EXP SECOND AC (2A)',
  'Booking Date 31-Dec-2024 12:31:41 HRS',
].join('\n');

test('reads an IRCTC slip: first station is from, last is to; "N.A." time is left for the rep', () => {
  const { fields, missing } = parseTicketText(ERS);
  assert.equal(fields.train_no, '22653');
  assert.equal(fields.date, '2025-03-01');
  assert.equal(fields.from_station, 'MADGAON (MAO)');
  assert.equal(fields.to_station, 'VASAI ROAD (BSR)');
  assert.equal(fields.time, null);
  assert.deepEqual(missing, ['time']);
});

test('an IRCTC slip with a printed departure time is read completely', () => {
  const { fields, missing } = parseTicketText(ERS.replace('Departure* N.A.', 'Departure* 13:30 01-Mar-2025'));
  assert.equal(fields.time, '13:30');
  assert.deepEqual(missing, []);
});
