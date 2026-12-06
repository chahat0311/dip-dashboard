// Ticket display helpers: field names, how a checked value is shown, and legs in one shape.
import { formatDate, formatTime } from '../../shared/format.js';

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
