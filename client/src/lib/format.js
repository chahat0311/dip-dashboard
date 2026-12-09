// FILE: client/src/lib/format.js  (display helpers for dates, times and ticket checks)
// Used by the ticket pages/components and other pages that show dates. Pure functions, no API calls.

// A2 F3: dates dd/mm/yyyy, times 12-hour. Server sends ISO dates and 24-hour HH:mm.
// "2027-01-12" -> "12/01/2027".
export const formatDate = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : (iso ?? '');
};

// "21:35" -> "09:35 PM".
export const formatTime = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  if (!m) return hhmm ?? '';
  const h = Number(m[1]);
  return `${String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0')}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};

// Any timestamp -> "12/01/2027, 09:35 PM" in India time, whatever the viewer's computer time zone is.
const IST = { timeZone: 'Asia/Kolkata' };
export const formatDateTimeIST = (value) => {
  if (!value) return '';
  const d = new Date(value);
  const date = new Intl.DateTimeFormat('en-GB', { ...IST, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', hour12: true }).format(d).toUpperCase();
  return `${date}, ${time}`;
};

// Friendly names for the `field` values in ticket_checks (see server c4-tickets/ticket.validation.js).
export const FIELD_LABELS = {
  train_no: 'Train number',
  date: 'Date',
  time: 'Departure time',
  from_station: 'From station',
  to_station: 'To station',
  layover_prev: 'Connection from the previous leg',
  layover_next: 'Connection to the next leg',
  leg: 'Itinerary leg',
  manual: 'Reviewer note',
};

export function formatCheckValue(field, value) {
  if (value == null || value === '') return 'Not found';
  if (field === 'date') return formatDate(value);
  if (field === 'time') return formatTime(value);
  return value;
}

/** Legs may arrive flat (from_station) or nested (from.station); normalise once. */
export function normalizeLeg(leg) {
  return {
    id: leg.id,
    seq: leg.seq,
    mode: leg.mode,
    train_no: leg.train_no,
    from: leg.from_station ?? leg.from?.station ?? leg.from_city ?? leg.from?.city ?? '',
    to: leg.to_station ?? leg.to?.station ?? leg.to_city ?? leg.to?.city ?? '',
    depart_at: leg.depart_at,
    arrive_at: leg.arrive_at,
  };
}

export const redChecks = (checks = []) => checks.filter((c) => c.flag_level === 'red');
