// FILE: c7-notifications/index.js  (feature: in-app notification bell)
// Flow: other features (tickets, constraints, edit requests, review) call createNotification /
// notifyGroupReps -> a row in the notifications table -> the client's bell
// (client/src/components/notifications/NotificationBell.jsx via client/src/api/notifications.js)
// polls GET /api/v1/notifications and shows unread items.
// Files: routes -> controller -> service -> repository (SQL).

// Public surface of C7. Other components import from here, never from the repository.
export { createNotification, notifyGroupReps } from './notification.service.js';
export { createNotificationRouter } from './notification.routes.js';
