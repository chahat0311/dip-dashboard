// FILE: c4-tickets/ticket.validation.js  (feature: ticket cross-check rules, no database)
// Used by: ticket.service.js (runChecks). Tested in ticket.validation.test.js and test/navreet.test.js.
// Rule codes stored in ticket_checks.rule_code:
//   LEG_MATCH, TRAIN_NO_MATCH, DATE_MATCH, TIME_MATCH, FROM_STATION_MATCH, TO_STATION_MATCH,
//   CONNECTION_ORDER, LAYOVER_MIN (and MANUAL_FLAG, written by the committee, not here).

// S5.2 cross-check rules. Pure functions (no I/O) so they can be unit-tested with plain objects.
// Inputs: the ticket's confirmed fields, the approved itinerary's legs, and min_transit_minutes (C6).
// Output: one row per check - {rule_code, field, expected, found, flag_level: 'ok' | 'red'}.
import { istDate, istTime } from '../../lib/ist.js';

// Normalise a station name: upper case, no punctuation, drop words like JN / JUNCTION / STATION.
const cleanName = (s) =>
  String(s ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\b(JN|JUNCTION|STATION|STN)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Split "PUNE JN (PUNE)" into a cleaned name plus any station codes in brackets.
function stationKeys(raw) {
  const text = String(raw ?? '');
  const codes = [...text.matchAll(/\(([^)]*)\)/g)].map((m) => cleanName(m[1])).filter(Boolean);
  return { name: cleanName(text.replace(/\([^)]*\)/g, ' ')), codes };
}

/** "PUNE JN (PUNE)" matches "Pune Jn". "Delhi" does not match "New Delhi" (different stations). */
export function stationsMatch(a, b) {
  const A = stationKeys(a);
  const B = stationKeys(b);
  if (!A.name || !B.name) return false;
  if (A.name === B.name) return true;
  const left = [A.name, ...A.codes];
  const right = [B.name, ...B.codes];
  return left.some((x) => right.includes(x));
}

// Ticket date + time (entered in IST) -> a real Date.
export function fieldsToDate(fields) {
  if (!fields?.date || !fields?.time) return null;
  const d = new Date(`${fields.date}T${fields.time}:00+05:30`);
  return Number.isNaN(d.getTime()) ? null : d;
}

// One check row; flag_level 'ok' or 'red'.
const row = (rule_code, field, expected, found, ok) => ({
  rule_code,
  field,
  expected: expected == null ? null : String(expected),
  found: found == null || found === '' ? null : String(found),
  flag_level: ok ? 'ok' : 'red',
});

// Which leg is this ticket for? The chosen leg if given, else the leg with the same train number
// (and the same date when the train appears more than once).
function pickLeg(fields, legs, legId) {
  if (legId) return legs.find((l) => l.id === legId) ?? null;
  const sameTrain = legs.filter((l) => l.train_no && fields.train_no && String(l.train_no) === String(fields.train_no));
  if (sameTrain.length <= 1) return sameTrain[0] ?? null;
  return sameTrain.find((l) => istDate(l.depart_at) === fields.date) ?? sameTrain[0];
}

const place = (leg, side) => leg[`${side}_station`] || leg[`${side}_city`] || '';

// Layover checks between two legs: arrive before the next departure, with at least minMinutes in between.
function connection(field, arriveAt, departAt, minMinutes) {
  const gap = Math.round((new Date(departAt) - new Date(arriveAt)) / 60000);
  const orderOk = gap >= 0;
  const out = [
    row(
      'CONNECTION_ORDER',
      field,
      'Arrives before the next train departs',
      orderOk ? `${gap} min before it departs` : `Arrives ${-gap} min after it departs`,
      orderOk,
    ),
  ];
  if (orderOk) out.push(row('LAYOVER_MIN', field, `At least ${minMinutes} min`, `${gap} min`, gap >= minMinutes));
  return out;
}

/**
 * @param fields   {train_no, date 'YYYY-MM-DD', time 'HH:mm', from_station, to_station}
 * @param legId    ticket.leg_id (may be null: we then try to match by train number)
 * @param legs     itinerary legs in order, each {id, train_no, from_*, to_*, depart_at, arrive_at}
 * @param siblingFields Map(legId -> parsed fields) of the other confirmed tickets, so a layover uses the
 *                 real departure time of the neighbouring ticket when we have it
 * @returns {{leg: object|null, checks: Array}}
 */
export function evaluateTicket({ fields, legId, legs, minTransitMinutes, siblingFields = new Map() }) {
  const leg = pickLeg(fields, legs, legId);
  if (!leg) {
    return {
      leg: null,
      checks: [
        row(
          'LEG_MATCH',
          'leg',
          'A leg of the approved itinerary',
          [fields.train_no, fields.date, fields.from_station && `${fields.from_station} to ${fields.to_station}`]
            .filter(Boolean)
            .join(', '),
          false,
        ),
      ],
    };
  }

  // Compare every ticket field with the leg.
  const checks = [];
  if (leg.train_no) {
    checks.push(
      row('TRAIN_NO_MATCH', 'train_no', leg.train_no, fields.train_no, String(leg.train_no).trim() === String(fields.train_no ?? '').trim()),
    );
  }
  const expDate = istDate(leg.depart_at);
  const expTime = istTime(leg.depart_at);
  checks.push(row('DATE_MATCH', 'date', expDate, fields.date, fields.date === expDate));
  checks.push(row('TIME_MATCH', 'time', expTime, fields.time, fields.time === expTime));
  checks.push(row('FROM_STATION_MATCH', 'from_station', place(leg, 'from'), fields.from_station, stationsMatch(place(leg, 'from'), fields.from_station)));
  checks.push(row('TO_STATION_MATCH', 'to_station', place(leg, 'to'), fields.to_station, stationsMatch(place(leg, 'to'), fields.to_station)));

  const idx = legs.findIndex((l) => l.id === leg.id);
  // Uploaded under the wrong leg? If the ticket fits another leg (same train and stations), say so plainly.
  if (checks.some((c) => c.flag_level === 'red')) {
    const fits = (l) => l.id !== leg.id && (!l.train_no || String(l.train_no).trim() === String(fields.train_no ?? '').trim())
      && stationsMatch(place(l, 'from'), fields.from_station) && stationsMatch(place(l, 'to'), fields.to_station);
    const other = legs.findIndex(fits);
    if (other >= 0) {
      const describe = (l, n) => `Leg ${n}: ${place(l, 'from')} to ${place(l, 'to')}`;
      checks.unshift(row('LEG_MATCH', 'leg', describe(leg, idx + 1), `This looks like the ticket for ${describe(legs[other], other + 1)}`, false));
    }
  }
  // Layovers: with the previous leg (using this ticket's time) and the next leg (using its ticket's time if known).
  const prev = legs[idx - 1];
  const next = legs[idx + 1];
  if (prev) {
    checks.push(...connection('layover_prev', prev.arrive_at, fieldsToDate(fields) ?? leg.depart_at, minTransitMinutes));
  }
  if (next) {
    const nextDepart = fieldsToDate(siblingFields.get(next.id)) ?? next.depart_at;
    checks.push(...connection('layover_next', leg.arrive_at, nextDepart, minTransitMinutes));
  }
  return { leg, checks };
}

/** Leg ids whose tickets must be re-checked when this leg's ticket changes (previous and next leg). */
export function neighbourLegIds(legs, legId) {
  const idx = legs.findIndex((l) => l.id === legId);
  return [legs[idx - 1]?.id, legs[idx + 1]?.id].filter(Boolean);
}

/**
 * Review status after the automatic checks run again. Red checks flag the ticket and clearing them un-flags it,
 * but a ticket the committee has approved stays approved: checks re-run when a neighbouring leg's ticket is
 * uploaded, and that must not silently undo the committee's decision (the new ticket carries its own flags).
 */
export function nextReviewStatus(current, anyRed) {
  if (current === 'verified') return 'verified';
  if (anyRed) return 'flagged';
  return current === 'flagged' ? 'unreviewed' : current;
}
