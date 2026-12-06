// The bell (C7): list my notifications, mark one or all read, and tell other bells on the page to refresh.
import { api } from '../../shared/api.js';

/** -> { items: [{id, kind, subject_type, subject_id, body, read_at, created_at}], unread_count } */
export const listNotifications = ({ limit } = {}) => api.get(`/notifications${limit ? `?limit=${encodeURIComponent(limit)}` : ''}`);
/** -> { notification, unread_count } */
export const markNotificationRead = (id) => api.post(`/notifications/${encodeURIComponent(id)}/read`);
/** -> { updated, unread_count } */
export const markAllNotificationsRead = () => api.post('/notifications/mark-all-read');

export const NOTIFICATIONS_CHANGED = 'dip:notifications-changed';
export const announceNotificationsChanged = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED));
