// S4.1 / S7.1 helpers for the website, kept out of React so they are easy to test.
// Times are entered and shown in India Standard Time (UTC+05:30), whatever the laptop's zone.

// ---------- State-then-city picker data (A2 F9) ----------
// Display data only: the server accepts any state and city text, and "Other" lets the rep type a city.
export const PLACES = {
  'Andhra Pradesh': ['Visakhapatnam', 'Vijayawada', 'Tirupati'],
  'Arunachal Pradesh': ['Itanagar', 'Tawang'],
  Assam: ['Guwahati', 'Jorhat', 'Tezpur', 'Dibrugarh'],
  Bihar: ['Patna', 'Gaya', 'Bodh Gaya'],
  Chhattisgarh: ['Raipur', 'Bastar'],
  Delhi: ['New Delhi'],
  Goa: ['Panaji', 'Margao'],
  Gujarat: ['Ahmedabad', 'Bhuj', 'Vadodara', 'Surat'],
  Haryana: ['Gurugram', 'Kurukshetra'],
  'Himachal Pradesh': ['Shimla', 'Dharamshala', 'Manali'],
  'Jammu and Kashmir': ['Srinagar', 'Jammu'],
  Jharkhand: ['Ranchi', 'Jamshedpur'],
  Karnataka: ['Bengaluru', 'Mysuru', 'Hampi', 'Mangaluru'],
  Kerala: ['Kochi', 'Thiruvananthapuram', 'Kozhikode', 'Munnar'],
  Ladakh: ['Leh'],
  'Madhya Pradesh': ['Bhopal', 'Indore', 'Khajuraho', 'Ujjain'],
  Maharashtra: ['Pune', 'Mumbai', 'Nagpur', 'Aurangabad'],
  Manipur: ['Imphal'],
  Meghalaya: ['Shillong', 'Cherrapunji'],
  Mizoram: ['Aizawl'],
  Nagaland: ['Kohima', 'Dimapur'],
  Odisha: ['Bhubaneswar', 'Puri', 'Konark'],
  Punjab: ['Amritsar', 'Chandigarh', 'Ludhiana'],
  Rajasthan: ['Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer'],
  Sikkim: ['Gangtok'],
  'Tamil Nadu': ['Chennai', 'Madurai', 'Coimbatore', 'Puducherry'],
  Telangana: ['Hyderabad', 'Warangal'],
  Tripura: ['Agartala'],
  'Uttar Pradesh': ['Varanasi', 'Lucknow', 'Agra'],
  Uttarakhand: ['Dehradun', 'Rishikesh', 'Haridwar'],
  'West Bengal': ['Kolkata', 'Darjeeling', 'Shantiniketan'],
};

export const STATES = Object.keys(PLACES).sort();
export const OTHER = '__other__';

export function citiesFor(state) {
  return PLACES[state] || [];
}

// ---------- Itinerary form ----------

const IST_OFFSET_MS = 330 * 60 * 1000;

export const MODES = [
  { value: 'train', label: 'Train' },
  { value: 'bus', label: 'Bus' },
  { value: 'flight', label: 'Flight' },
  { value: 'road', label: 'Road' },
  { value: 'other', label: 'Other' },
];

export const FIELD_LABELS = {
  from_state: 'From state', from_city: 'From city', from_station: 'From station',
  to_state: 'To state', to_city: 'To city', to_station: 'To station',
  mode: 'Mode', train_no: 'Train number', depart_at: 'Departure', arrive_at: 'Arrival',
};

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
  for (const f of fields) map[`${f.leg ?? 0}.${f.field}`] = f.message;
  return map;
}

// Failed auto-checks per leg and field, so the form can mark the field that failed.
export function failedCheckMap(checks = []) {
  const map = {};
  for (const c of checks) {
    if (!c.passed && c.leg_seq && c.field) map[`${c.leg_seq}.${c.field}`] = c.reason;
  }
  return map;
}

const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric',
});
const TIME_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
});

// A2: dd/mm/yyyy and 12-hour time.
export function formatWhen(value) {
  if (!value) return '';
  const d = new Date(value);
  return `${DATE_FMT.format(d)} ${TIME_FMT.format(d)}`;
}

export const RULE_LABELS = {
  mandatory_fields: 'Mandatory fields',
  future_dates: 'Dates in the future',
  time_order: 'Times in order',
  continuity: 'Legs connect',
  constraints: 'Travel constraints',
};

export const ACCOUNT_ERRORS = {
  not_on_roster: 'This Google account is not on the DIP roster. Sign in with your FLAME account, or ask the DIP office to add you.',
  email_not_verified: 'Google has not verified this email address, so it cannot be used to sign in.',
  invalid_state: 'The sign-in link expired or was opened twice. Please start again.',
  cancelled: 'Sign-in was cancelled.',
  google_error: 'Google sign-in did not complete. Please try again in a minute.',
  google_not_configured: 'Google sign-in is not set up on this server yet.',
};

export function accountErrorMessage(reason) {
  return ACCOUNT_ERRORS[reason] || ACCOUNT_ERRORS.not_on_roster;
}
