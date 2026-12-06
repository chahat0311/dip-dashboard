// C4's outward dependencies, kept in one file so they are easy to swap for the real services.
import { notifyGroupReps } from '../c7-notifications/notification.service.js';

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

// C7 (Notifications): a flagged ticket sends the group's rep an in-app notice (the bell), in the same transaction.
export async function notifyTicketFlagged(db, ticket, redChecks) {
  const what = redChecks.map((c) => (c.rule_code === 'MANUAL_FLAG' ? `committee note: ${c.found}` : c.field)).join(', ');
  await notifyGroupReps(db, ticket.group_id, {
    kind: 'ticket_flagged', subjectType: 'ticket', subjectId: ticket.id,
    body: `A ticket needs a change (${what}). Open Tickets to see what does not match.`,
  });
}
