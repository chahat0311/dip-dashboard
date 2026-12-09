// FILE: client/src/components/notifications/NotificationBell.jsx
// Data: hooks/useNotifications.js -> api/notifications.js -> server c7-notifications. Polls every 30 s.
// Shown in the top bar by App.jsx.

// N1 / REP-14: bell icon with unread badge for the shared header (rep, committee and head).
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useNotifications } from '../../hooks/useNotifications.js';
import { badgeText } from '../../lib/notificationFormat.js';
import NotificationItem from './NotificationItem.jsx';
import '../../styles/notifications.css';

const POLL_MS = 30_000;

export default function NotificationBell() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  // The route is the refreshKey, so every page change also refreshes the badge.
  const { items, unreadCount, loading, error, markRead, markAllRead } = useNotifications({
    limit: 50, pollMs: POLL_MS, refreshKey: pathname,
  });

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKeyDown = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="nf-bell" ref={rootRef}>
      <button
        type="button"
        className="nf-bell__btn"
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
          <path
            fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
            d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9zM10 19a2 2 0 0 0 4 0"
          />
        </svg>
        {unreadCount > 0 && <span className="nf-badge" aria-hidden="true">{badgeText(unreadCount)}</span>}
      </button>

      {open && (
        <div className="nf-panel" role="dialog" aria-label="Notifications">
          <div className="nf-panel__head">
            <strong>Notifications</strong>
            <button type="button" className="nf-link" onClick={markAllRead} disabled={unreadCount === 0}>
              Mark all as read
            </button>
          </div>
          {error && <p className="nf-error" role="alert">{error}</p>}
          {loading ? (
            <p className="nf-empty">Loading…</p>
          ) : items.length === 0 ? (
            <p className="nf-empty">You have no notifications yet.</p>
          ) : (
            <ul className="nf-list">
              {items.map((n) => <NotificationItem key={n.id} notification={n} onRead={markRead} />)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
