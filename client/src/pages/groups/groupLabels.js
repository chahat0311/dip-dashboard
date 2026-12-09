// FILE: client/src/pages/groups/groupLabels.js
// Shared by HomePage.jsx, GroupsPage.jsx and GroupDetailPage.jsx. Works on the group summary fields from
// GET /groups (tickets_missing, tickets_awaiting, tickets_flagged, delay_minutes, ...).

// Shared wording and links for the Home and Groups pages.

/** Tickets still needing something: not uploaded, waiting for approval, or sent back for changes. */
export const pendingTickets = (g) => g.tickets_missing + g.tickets_awaiting + g.tickets_flagged;

/** Ticket status of one itinerary leg, in the words used on the Tickets filter. */
export function ticketLabel(leg) {
  if (!leg.ticket_id) return 'Not submitted';
  return { verified: 'Approved', flagged: 'Needs change', unreviewed: 'Awaiting approval' }[leg.review_status];
}

/** Groups page filters (?show=...). The Home cards link straight to these. */
export const GROUP_FILTERS = [
  ['all', 'All', () => true],
  ['review', 'To review', (g) => g.itinerary_status === 'Pending review' && g.itinerary_check === 'Passed'],
  ['failed', 'Check failed', (g) => g.itinerary_status === 'Pending review' && g.itinerary_check === 'Failed'],
  ['changes', 'Changes requested', (g) => g.itinerary_status === 'Changes requested'],
  ['approved', 'Approved', (g) => g.itinerary_status === 'Approved'],
  ['none', 'No itinerary', (g) => !g.itinerary_status],
  ['tickets', 'Tickets pending', (g) => pendingTickets(g) > 0],
  ['delayed', 'Delayed 30+ min', (g) => g.delay_minutes > 30],
  ['geotags', 'Missing geotags today', (g) => g.geotags_today < 3],
];

/** Committee Tickets page, optionally for one group and one status. */
export function ticketsLink({ group, status } = {}) {
  const qs = new URLSearchParams();
  if (group) qs.set('group', group);
  if (status) qs.set('status', status);
  return `/committee/tickets${qs.size ? `?${qs}` : ''}`;
}
