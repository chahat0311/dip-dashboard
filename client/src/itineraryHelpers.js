// FILE: client/src/itineraryHelpers.js  (non-React helpers for the Itinerary page and the login page)
// Used by: ItineraryPage.jsx, components/itinerary/*, LoginPage.jsx (error texts). Tested in client/test/navreet.test.js.
// Mirrors the server's rules in server/src/itineraryController.js and server/src/autoCheck.js.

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

// Railway station names that are not simply "<city> Jn": used when a ticket PDF fills a leg.
const STATION_CITIES = {
  MADGAON: 'Margao', 'MUMBAI CSMT': 'Mumbai', CSMT: 'Mumbai', 'MUMBAI CENTRAL': 'Mumbai', 'LOKMANYA TILAK': 'Mumbai',
  DADAR: 'Mumbai', BANDRA: 'Mumbai', HOWRAH: 'Kolkata', SEALDAH: 'Kolkata', SECUNDERABAD: 'Hyderabad', KACHEGUDA: 'Hyderabad',
  ERNAKULAM: 'Kochi', TRIVANDRUM: 'Thiruvananthapuram', 'H NIZAMUDDIN': 'New Delhi', 'HAZRAT NIZAMUDDIN': 'New Delhi',
  'DELHI SARAI ROHILLA': 'New Delhi', 'OLD DELHI': 'New Delhi', DELHI: 'New Delhi', 'KSR BENGALURU': 'Bengaluru',
  BANGALORE: 'Bengaluru', 'MGR CHENNAI': 'Chennai', MYSORE: 'Mysuru', MANGALORE: 'Mangaluru', VARANASI: 'Varanasi',
};

/** The state that a city in our list belongs to, or ''. */
export function stateForCity(city) {
  const c = String(city ?? '').trim().toLowerCase();
  return Object.keys(PLACES).find((state) => PLACES[state].some((x) => x.toLowerCase() === c)) || '';
}

/** "PUNE JN (PUNE)" -> { state: 'Maharashtra', city: 'Pune' }; null when the station is not a city we know. */
// Clean the station name, try the special station->city list first, then any known city name it starts with.
export function placeForStation(station) {
  const name = String(station ?? '').toUpperCase().replace(/\([^)]*\)/g, ' ').replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const alias = Object.keys(STATION_CITIES).sort((a, b) => b.length - a.length).find((k) => name === k || name.startsWith(`${k} `));
  const cities = Object.values(PLACES).flat().sort((a, b) => b.length - a.length);
  const city = alias ? STATION_CITIES[alias] : cities.find((c) => name === c.toUpperCase() || name.startsWith(`${c.toUpperCase()} `));
  return city ? { state: stateForCity(city), city } : null;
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

// Form values -> the JSON body POST /groups/:gid/itineraries expects (trimmed, times in IST ISO format).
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

// Titles for the auto-check rule codes stored in auto_check_results (server autoCheck.js).
export const RULE_LABELS = {
  mandatory_fields: 'Mandatory fields',
  future_dates: 'Dates in the future',
  time_order: 'Times in order',
  continuity: 'Legs connect',
  constraints: 'Travel constraints',
  stays: 'Stays match travel',
};

// Text for each ?reason= the server's Google callback can send to /account-error.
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

/** "Tue, 12 Jan 2027" for a YYYY-MM-DD day. */
export const dayLabel = (day) => (day
  ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  : '');
