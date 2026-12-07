// C4's outward dependencies, kept in one file so they are easy to swap for the real services.

// C6 (Constraints and Travel Rules): GET /settings/travel-rules -> min_transit_minutes.
// Replace with a call to your C6 SettingsService if you have one.
const DEFAULT_MIN_TRANSIT_MINUTES = 30;

export async function getMinTransitMinutes(db) {
  const { rows } = await db.query("SELECT value FROM settings WHERE key = 'min_transit_minutes'");
  let v = rows[0]?.value;
  if (typeof v === 'string') v = v.replace(/"/g, '');
  if (v && typeof v === 'object') v = v.value ?? v.minutes;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_MIN_TRANSIT_MINUTES;
}

// C7: tell the group's rep in the notification bell when a ticket is rejected, needs a look, or is approved.
async function notifyRep(db, ticket, kind, body) {
  await db.query(
    `INSERT INTO notifications (user_id, kind, subject_type, subject_id, body)
     SELECT u.id, $2, 'ticket', $1, $3
       FROM itineraries i
       JOIN roster_entries re ON re.group_id = i.group_id AND re.active
       JOIN roles r ON r.id = re.role_id AND r.code = 'rep'
       JOIN users u ON u.email = re.email
      WHERE i.id = $4`,
    [ticket.id, kind, body, ticket.itinerary_id]);
}

const legName = async (db, ticket) => {
  if (!ticket.leg_id) return 'your ticket';
  const { rows: [l] } = await db.query('SELECT seq FROM itinerary_legs WHERE id = $1', [ticket.leg_id]);
  return l ? `your leg ${l.seq} ticket` : 'your ticket';
};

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
