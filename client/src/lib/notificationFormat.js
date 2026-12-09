// FILE: client/src/lib/notificationFormat.js
// Used by: components/notifications/NotificationBell.jsx and NotificationItem.jsx. Tested in client/test/notifications.test.js.

// Display helpers for in-app notifications. Pure functions so they are easy to unit test.
// Titles for each notification `kind` the server writes (tickets, itinerary decisions, constraints, trip mode).
const KIND_LABELS = {
  itinerary_approved: 'Itinerary approved',
  itinerary_changes_requested: 'Changes requested',
  ticket_flagged: 'Ticket needs change',
  ticket_verified: 'Ticket approved',
  constraint_changed: 'Travel restriction',
  trip_mode: 'Trip mode',
};

export function kindLabel(kind) {
  if (KIND_LABELS[kind]) return KIND_LABELS[kind];
  const text = String(kind ?? '').replace(/_/g, ' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : 'Notice';
}

export const badgeText = (count) => (count > 99 ? '99+' : String(count));

/** "just now", "5 min ago", "3 h ago", "2 d ago"; older than a week falls back to the caller's date format. */
export function timeAgo(value, now = Date.now()) {
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';
  const seconds = Math.max(0, Math.round((now - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days < 8 ? `${days} d ago` : null;
}
