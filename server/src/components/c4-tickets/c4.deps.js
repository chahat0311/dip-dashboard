// FILE: c4-tickets/c4.deps.js  (tickets -> other components)
// What it does: the tickets component's outside dependencies in one place:
//   - minimum transfer time between legs, from the settings table (key 'min_transit_minutes');
//   - messages to the group's rep in the notification bell (c7-notifications, notifications table).
// Used by: ticket.service.js.

// C4's outward dependencies, kept in one file so they are easy to swap for the real services.
import { notifyGroupReps } from '../c7-notifications/notification.service.js';

// C6 (Constraints and Travel Rules): GET /settings/travel-rules -> min_transit_minutes.
// Replace with a call to your C6 SettingsService if you have one.
const DEFAULT_MIN_TRANSIT_MINUTES = 30;

// Read the setting; it may be stored as a number, a quoted string or { value } JSON. Default 30 minutes.
export async function getMinTransitMinutes(db) {
  const { rows } = await db.query("SELECT value FROM settings WHERE key = 'min_transit_minutes'");
  let v = rows[0]?.value;
  if (typeof v === 'string') v = v.replace(/"/g, '');
  if (v && typeof v === 'object') v = v.value ?? v.minutes;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_MIN_TRANSIT_MINUTES;
}

// C7 (Notifications): tell the group's rep in the bell, in the same transaction, when a ticket is rejected,
// needs a look, or is approved. Uses C7's shared notifyGroupReps; the message names the leg.
// Which group owns the ticket (taken from the ticket row, or looked up through its itinerary).
async function groupOf(db, ticket) {
  if (ticket.group_id) return ticket.group_id;
  const { rows: [it] } = await db.query('SELECT group_id FROM itineraries WHERE id = $1', [ticket.itinerary_id]);
  return it?.group_id;
}

// "your leg 2 ticket" when we know the leg, otherwise "your ticket".
const legName = async (db, ticket) => {
  if (!ticket.leg_id) return 'your ticket';
  const { rows: [l] } = await db.query('SELECT seq FROM itinerary_legs WHERE id = $1', [ticket.leg_id]);
  return l ? `your leg ${l.seq} ticket` : 'your ticket';
};

async function notifyRep(db, ticket, kind, body) {
  const groupId = await groupOf(db, ticket);
  if (groupId != null) await notifyGroupReps(db, groupId, { kind, subjectType: 'ticket', subjectId: ticket.id, body });
}

// Ticket rejected by the committee (MANUAL_FLAG) or failed an automatic check -> tell the rep.
export async function notifyTicketFlagged(db, ticket, redChecks) {
  const manual = redChecks.find((c) => c.rule_code === 'MANUAL_FLAG');
  const what = await legName(db, ticket);
  await notifyRep(db, ticket, 'ticket_flagged', manual
    ? `The committee rejected ${what}: ${manual.found} Upload a corrected ticket on the Tickets page.`
    : `Some details on ${what} do not match your itinerary. Check the Tickets page.`);
}

export async function notifyTicketVerified(db, ticket) {
  await notifyRep(db, ticket, 'ticket_verified', `The committee approved ${await legName(db, ticket)}.`);
}
