// FILE: client/src/components/notifications/NotificationItem.jsx - display only (data comes from NotificationBell.jsx).

// One notification row, used by the bell dropdown and the Notifications page.
// Unread rows are bold with a dot; clicking an unread row marks it read.
import { formatDateTimeIST } from '../../lib/format.js';
import { kindLabel, timeAgo } from '../../lib/notificationFormat.js';
import '../../styles/notifications.css';

export default function NotificationItem({ notification: n, onRead }) {
  const unread = !n.read_at;
  const absolute = formatDateTimeIST(n.created_at);
  const relative = timeAgo(n.created_at);
  return (
    <li className={`nf-item${unread ? ' is-unread' : ''}`}>
      <button
        type="button"
        className="nf-item__btn"
        onClick={() => { if (unread) onRead(n.id); }}
        aria-label={`${unread ? 'Unread. ' : ''}${kindLabel(n.kind)}. ${n.body}${unread ? ' Click to mark as read.' : ''}`}
      >
        <span className="nf-dot" aria-hidden="true" />
        <span className="nf-item__text">
          <span className="nf-kind">{kindLabel(n.kind)}</span>
          <span className="nf-body">{n.body}</span>
          <time className="nf-time" dateTime={n.created_at} title={absolute}>
            {relative ?? absolute}
          </time>
        </span>
      </button>
    </li>
  );
}
