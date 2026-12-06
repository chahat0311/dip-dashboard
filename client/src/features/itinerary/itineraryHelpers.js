// Itinerary form helpers (S4.1), kept out of React so they are easy to test: empty rows, form <-> API shapes,
// error maps for the red outlines, and check labels. Times are entered in India time (UTC+05:30).

const IST_OFFSET_MS = 330 * 60 * 1000;

export const MODES = [
  { value: 'train', label: 'Train' },
  { value: 'bus', label: 'Bus' },
  { value: 'flight', label: 'Flight' },
  { value: 'road', label: 'Road' },
  { value: 'other', label: 'Other' },
];

// A new leg starts where the previous one ended.
export function emptyLeg(previous) {
  return {
    from_state: previous?.to_state || '',
    from_city: previous?.to_city || '',
    from_station: previous?.to_station || '',
    to_state: '', to_city: '', to_station: '',
    mode: 'train', train_no: '', depart_at: '', arrive_at: '',
  };
}

// "2027-01-12T21:35" from a datetime-local input -> "2027-01-12T21:35:00+05:30".
export function localToIso(value) {
  return value ? `${value}:00+05:30` : '';
}

// Any ISO time -> "2027-01-12T21:35" in IST, for a datetime-local input.
export function isoToLocal(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 16);
}

export function toPayload(legs) {
  return legs.map((leg) => ({
    from_state: leg.from_state.trim(),
    from_city: leg.from_city.trim(),
    from_station: leg.from_station.trim(),
    to_state: leg.to_state.trim(),
    to_city: leg.to_city.trim(),
    to_station: leg.to_station.trim(),
    mode: leg.mode,
    train_no: leg.mode === 'train' ? leg.train_no.trim() : '',
    depart_at: localToIso(leg.depart_at),
    arrive_at: localToIso(leg.arrive_at),
  }));
}

// Saved legs (from the API) back into form values, for "submit a revised version".
export function fromSaved(legs) {
  return legs.map((leg) => ({
    from_state: leg.from_state || '', from_city: leg.from_city || '', from_station: leg.from_station || '',
    to_state: leg.to_state || '', to_city: leg.to_city || '', to_station: leg.to_station || '',
    mode: leg.mode || 'train', train_no: leg.train_no || '',
    depart_at: isoToLocal(leg.depart_at), arrive_at: isoToLocal(leg.arrive_at),
  }));
}

// Server 422 field errors -> { "1.to_city": "To city is required." }
export function fieldErrorMap(fields = []) {
  const map = {};
  for (const f of fields) map[f.stay ? `s${f.stay}.${f.field}` : `${f.leg ?? 0}.${f.field}`] = f.message;
  return map;
}

// Failed auto-checks per leg and field, so the form can mark the field that failed.
export function failedCheckMap(checks = []) {
  const map = {};
  for (const c of checks) {
    if (!c.passed && c.leg_seq && c.field) map[`${c.leg_seq}.${c.field}`] = c.reason;
    if (!c.passed && !c.leg_seq && /^s\d+\./.test(c.field ?? '')) map[c.field] = c.reason; // a stay field, e.g. "s1.check_in"
  }
  return map;
}

export const RULE_LABELS = {
  mandatory_fields: 'Mandatory fields',
  future_dates: 'Dates in the future',
  time_order: 'Times in order',
  continuity: 'Legs connect',
  constraints: 'Travel constraints',
  stays: 'Stays match travel',
};

// ---------- Stays (where the group sleeps) ----------

export const emptyStay = (previousLeg) => ({
  name: '', state: previousLeg?.to_state || '', city: previousLeg?.to_city || '',
  address: '', location_link: '', check_in: previousLeg?.arrive_at?.slice(0, 10) || '', check_out: '',
});

export const staysToPayload = (stays) => stays.map((st) => ({
  name: st.name.trim(), state: st.state.trim(), city: st.city.trim(), address: st.address.trim(),
  location_link: st.location_link.trim(), check_in: st.check_in, check_out: st.check_out,
}));

export const staysFromSaved = (stays = []) => stays.map((st) => ({
  name: st.name || '', state: st.state || '', city: st.city || '', address: st.address || '',
  location_link: st.location_link || '', check_in: st.check_in || '', check_out: st.check_out || '',
}));
