// FILE: server/src/autoCheck.js  (feature: itinerary auto-check rules)
// Input:  legs (itinerary_legs rows), stays (itinerary_stays rows), active constraints (constraints table).
// Output: an array of { rule, field, leg_seq, passed, reason } rows, stored in auto_check_results.
// Called by: itineraryController.js (runItineraryCheck, after each submission, usually on the worker)
//            and services/constraintImpact.js (re-checks every itinerary when a constraint changes).
// Rules: 1 mandatory fields, 2 future dates, 3 time order, 4 continuity, 5 constraints, 6 stays.

// S4.2: the automated pre-booking check (A1 US4). Pure function: same input, same result,
// no database, so it is fast (well inside the 30 s target) and easy to test.
// It returns one row per rule, and one per leg for per-leg rules, each passed or failed
// with a reason that names the field (A3 REP-03: "failed checks name the field").

const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric',
});
const TIME_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
});

// A2: dates as dd/mm/yyyy and times in 12-hour format.
export function formatWhen(value) {
  const d = new Date(value);
  return `${DATE_FMT.format(d)} ${TIME_FMT.format(d)}`;
}

// Case- and space-insensitive comparison for city/state names.
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

// Build one result row in the shape stored in auto_check_results.
function result(rule, passed, reason, { field = null, leg_seq = null } = {}) {
  return { rule, field, leg_seq, passed, reason };
}

// Constraint dates are calendar days. Compare them with the leg's day in India time,
// so a train arriving at 00:15 IST on the first restricted day is caught on any server.
const istDay = (when) => new Date(new Date(when).getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
const pad = (n) => String(n).padStart(2, '0');
// Postgres DATE values arrive as local-midnight Dates; text dates as 'YYYY-MM-DD'.
const dayOf = (v) => (v instanceof Date ? `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}` : String(v).slice(0, 10));

// Does a constraint (state, optional city, date range) cover this place on this day? Both ends inclusive.
function constraintHits(c, state, city, when) {
  if (!same(c.state, state)) return false;
  if (c.city && !same(c.city, city)) return false;
  const day = istDay(when);
  return (!c.start_date || day >= dayOf(c.start_date)) && (!c.end_date || day <= dayOf(c.end_date));
}

// Human sentence for a failed constraint, e.g. "Shimla, Himachal Pradesh is restricted from 01/12/2026 to 05/12/2026 (snow)".
function describeConstraint(c) {
  const where = c.city ? `${c.city}, ${c.state}` : c.state;
  const from = c.start_date ? DATE_FMT.format(new Date(c.start_date)) : null;
  const to = c.end_date ? DATE_FMT.format(new Date(c.end_date)) : null;
  const dates = from && to ? ` from ${from} to ${to}` : '';
  return `${where} is restricted${dates}${c.reason ? ` (${c.reason})` : ''}`;
}

// Main entry point: runs rules 1-6 in order and returns all result rows.
// Each rule adds either one "passed" row or one "failed" row per problem.
export function autoCheck(legs, { constraints = [], now = new Date(), stays = [] } = {}) {
  const out = [];

  // 1. Mandatory fields: train legs need both stations so tickets can be cross-checked later (US5).
  let missing = 0;
  legs.forEach((leg, i) => {
    if (leg.mode !== 'train') return;
    for (const field of ['from_station', 'to_station']) {
      if (!leg[field]) {
        missing += 1;
        const label = field === 'from_station' ? 'From station' : 'To station';
        out.push(result('mandatory_fields', false, `Leg ${i + 1}: ${label} is required for a train leg.`,
          { field, leg_seq: i + 1 }));
      }
    }
  });
  if (!missing) out.push(result('mandatory_fields', true, 'All mandatory fields are filled in.'));

  // 2. Dates are in the future: nobody books tickets for a trip that has already started.
  const pastLegs = legs
    .map((leg, i) => ({ leg, seq: i + 1 }))
    .filter(({ leg }) => new Date(leg.depart_at) <= now);
  for (const { leg, seq } of pastLegs) {
    out.push(result('future_dates', false,
      `Leg ${seq}: Departure ${formatWhen(leg.depart_at)} is in the past.`, { field: 'depart_at', leg_seq: seq }));
  }
  if (!pastLegs.length) out.push(result('future_dates', true, 'Every departure is in the future.'));

  // 3. Time order: each leg leaves after the previous one arrives.
  let orderFails = 0;
  for (let i = 1; i < legs.length; i++) {
    const prev = legs[i - 1];
    const leg = legs[i];
    if (new Date(leg.depart_at) < new Date(prev.arrive_at)) {
      orderFails += 1;
      out.push(result('time_order', false,
        `Leg ${i + 1}: Departure ${formatWhen(leg.depart_at)} is before leg ${i} arrives (${formatWhen(prev.arrive_at)}).`,
        { field: 'depart_at', leg_seq: i + 1 }));
    }
  }
  if (!orderFails) out.push(result('time_order', true, 'Each leg departs after the previous one arrives.'));

  // 4. Continuity: each leg starts in the city where the previous one ended.
  let gapFails = 0;
  for (let i = 1; i < legs.length; i++) {
    const prev = legs[i - 1];
    const leg = legs[i];
    if (!same(prev.to_city, leg.from_city) || !same(prev.to_state, leg.from_state)) {
      gapFails += 1;
      out.push(result('continuity', false,
        `Leg ${i + 1}: From city is ${leg.from_city}, but leg ${i} ends in ${prev.to_city}.`,
        { field: 'from_city', leg_seq: i + 1 }));
    }
  }
  if (!gapFails) out.push(result('continuity', true, 'Each leg starts where the previous one ended.'));

  // 5. Active travel constraints set by the committee (US6).
  let hits = 0;
  legs.forEach((leg, i) => {
    for (const c of constraints) {
      const atDestination = constraintHits(c, leg.to_state, leg.to_city, leg.arrive_at);
      const atOrigin = constraintHits(c, leg.from_state, leg.from_city, leg.depart_at);
      if (atDestination || atOrigin) {
        hits += 1;
        out.push(result('constraints', false, `Leg ${i + 1}: ${describeConstraint(c)}.`,
          { field: atDestination ? 'to_city' : 'from_city', leg_seq: i + 1 }));
      }
    }
  });
  if (!hits) {
    out.push(result('constraints', true, constraints.length
      ? 'No leg conflicts with an active travel constraint.'
      : 'No active travel constraints.'));
  }

  out.push(...checkStays(legs, stays));
  return out;
}

// 6. Stays fit the travel (dates are calendar days in India time):
//    the stay is in a place a leg goes to, the group arrives on the check-in day (not after it, which wastes
//    a booked night, and not before it, which leaves a night with nowhere to sleep), leaves no later than
//    check-out, and two stays do not overlap.
const showDay = (d) => d.split('-').reverse().join('/');

export function checkStays(legs, stays) {
  const out = [];
  // Failed stay rows use field "s<stay>.<field>" so the form can highlight the right stay input.
  const fail = (seq, field, reason) => out.push(result('stays', false, `Stay ${seq}: ${reason}`, { field: `s${seq}.${field}` }));
  stays.forEach((st, i) => {
    const seq = i + 1;
    if (st.check_out <= st.check_in) return fail(seq, 'check_out', 'Check-out must be after check-in.');
    const arrivals = legs.filter((l) => same(l.to_city, st.city) && same(l.to_state, st.state));
    if (!arrivals.length) return fail(seq, 'city', `No leg of the trip arrives in ${st.city}.`);
    // the arrival that belongs to this stay: the last one on or before check-out
    const arrival = arrivals.filter((l) => istDay(l.arrive_at) <= st.check_out).at(-1) || arrivals[0];
    const arrived = istDay(arrival.arrive_at);
    if (arrived > st.check_in) {
      return fail(seq, 'check_in', `Booked from ${showDay(st.check_in)}, but you arrive in ${st.city} on ${showDay(arrived)}.`);
    }
    if (arrived < st.check_in) {
      return fail(seq, 'check_in', `You arrive in ${st.city} on ${showDay(arrived)}, but the stay starts on ${showDay(st.check_in)}. Nothing is booked for that night.`);
    }
    const leaving = legs.find((l) => same(l.from_city, st.city) && same(l.from_state, st.state) && new Date(l.depart_at) > new Date(arrival.arrive_at));
    if (leaving && istDay(leaving.depart_at) > st.check_out) {
      return fail(seq, 'check_out', `You leave ${st.city} on ${showDay(istDay(leaving.depart_at))}, but check out on ${showDay(st.check_out)}. Nothing is booked for the nights in between.`);
    }
    return null;
  });
  // Overlap check: sort stays by check-in and compare each with the one before it.
  const sorted = stays.map((st, i) => ({ ...st, seq: i + 1 })).sort((a, b) => (a.check_in < b.check_in ? -1 : 1));
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].check_in < sorted[i - 1].check_out) {
      fail(sorted[i].seq, 'check_in', `Overlaps with stay ${sorted[i - 1].seq}.`);
    }
  }
  if (!out.length) out.push(result('stays', true, stays.length ? 'Every stay matches your travel dates.' : 'No stays added yet.'));
  return out;
}
