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

// C7 (Notifications and Email): "ticket flagged" notice. No-op until C7's service is wired in.
// A3 5.2 / A2 REP-14: in-app notice for the Rep, committee and Fellows; email to the Rep only.
// eslint-disable-next-line no-unused-vars
export async function notifyTicketFlagged(db, ticket, redChecks) {
  // await notificationService.ticketFlagged({ db, ticketId: ticket.id, groupId: ticket.group_id, checks: redChecks });
}
