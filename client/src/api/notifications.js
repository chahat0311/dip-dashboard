// FILE: client/src/api/notifications.js  (API calls for the notification bell)
// Server: server/src/components/c7-notifications (GET /notifications, POST /:id/read, POST /mark-all-read).
// Used by: hooks/useNotifications.js -> components/notifications/NotificationBell.jsx.

// N1 (C7) API calls. Same conventions as src/api.js: session cookie, base URL from VITE_API_URL,
// errors in the {error:{code,message}} shape. Kept in its own file so no shared client code changes.
import { ApiError } from '../api.js';
import { apiBaseUrl } from '../health.js';

async function call(path, { method = 'GET', fetchImpl = (...args) => fetch(...args) } = {}) {
  const res = await fetchImpl(`${apiBaseUrl()}/api/v1/notifications${path}`, { method, credentials: 'include' });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

/** -> { items: [{id, kind, subject_type, subject_id, body, read_at, created_at}], unread_count } */
export const listNotifications = ({ limit } = {}) => call(limit ? `?limit=${encodeURIComponent(limit)}` : '');

/** -> { notification, unread_count } */
export const markNotificationRead = (id) => call(`/${encodeURIComponent(id)}/read`, { method: 'POST' });

/** -> { updated, unread_count } */
export const markAllNotificationsRead = () => call('/mark-all-read', { method: 'POST' });

// Tells every mounted bell / page to refetch (the bell and the page keep separate copies).
export const NOTIFICATIONS_CHANGED = 'dip:notifications-changed';
export const announceNotificationsChanged = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
