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

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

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

function describeConstraint(c) {
  const where = c.city ? `${c.city}, ${c.state}` : c.state;
  const from = c.start_date ? DATE_FMT.format(new Date(c.start_date)) : null;
  const to = c.end_date ? DATE_FMT.format(new Date(c.end_date)) : null;
  const dates = from && to ? ` from ${from} to ${to}` : '';
  return `${where} is restricted${dates}${c.reason ? ` (${c.reason})` : ''}`;
}

export function autoCheck(legs, { constraints = [], now = new Date() } = {}) {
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

  return out;
}
