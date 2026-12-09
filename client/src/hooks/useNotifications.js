// FILE: client/src/hooks/useNotifications.js  (React hook behind the notification bell)
// Data: api/notifications.js -> GET/POST /api/v1/notifications (server c7-notifications).
// Used by: components/notifications/NotificationBell.jsx.

import { useCallback, useEffect, useState } from 'react';
import {
  NOTIFICATIONS_CHANGED, announceNotificationsChanged, listNotifications,
  markAllNotificationsRead, markNotificationRead,
} from '../api/notifications.js';
import { usePolling } from './usePolling.js';

/**
 * Loads the signed-in user's notifications and keeps them fresh:
 *  - polls every `pollMs` (0 = no polling),
 *  - refetches when `refreshKey` changes (the bell passes the current route),
 *  - refetches when another component announces a change (mark read / mark all read).
 */
export function useNotifications({ limit = 20, pollMs = 0, refreshKey } = {}) {
  const [state, setState] = useState({ items: [], unreadCount: 0, loading: true, error: null });

  // Fetch the list and unread count; keep the old list if a refresh fails.
  const refresh = useCallback(async () => {
    try {
      const data = await listNotifications({ limit });
      setState({ items: data.items, unreadCount: data.unread_count, loading: false, error: null });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message || 'Could not load notifications.' }));
    }
  }, [limit]);

  // Refresh on first render / route change, on a timer, and when another component says notifications changed.
  useEffect(() => { refresh(); }, [refresh, refreshKey]);
  usePolling(refresh, { intervalMs: pollMs, enabled: pollMs > 0 });
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, refresh);
    return () => window.removeEventListener(NOTIFICATIONS_CHANGED, refresh);
  }, [refresh]);

  // Mark one read on the server, update it in place, then tell other bells/pages to refresh.
  const markRead = useCallback(async (id) => {
    try {
      const { notification, unread_count: unreadCount } = await markNotificationRead(id);
      setState((s) => ({
        ...s, unreadCount, error: null, items: s.items.map((n) => (n.id === notification.id ? notification : n)),
      }));
      announceNotificationsChanged();
    } catch (err) {
      setState((s) => ({ ...s, error: err.message || 'Could not mark as read.' }));
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setState((s) => ({
        ...s, unreadCount: 0, error: null, items: s.items.map((n) => (n.read_at ? n : { ...n, read_at: readAt })),
      }));
      announceNotificationsChanged();
    } catch (err) {
      setState((s) => ({ ...s, error: err.message || 'Could not mark all as read.' }));
    }
  }, []);

  return { ...state, refresh, markRead, markAllRead };
}
