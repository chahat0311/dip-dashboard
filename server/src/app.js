// The Express app: middleware, then one router per feature, then the shared error handler.
// The pool, repositories, Google client and clock are injected so tests can pass fakes (no database, no network).
import express from 'express';
import cors from 'cors';
import { auditDenials } from './shared/access.js';
import { localFilesRouter } from './shared/storage.js';
import { authRoutes, createAuthRepos, createGoogleClient, loadConfig, loadUser } from './features/auth/auth.js';
import { createGroupsRouter } from './features/groups/groups.routes.js';
import { createItineraryRepos, itineraryRoutes } from './features/itineraries/itinerary.routes.js';
import { createReviewRouter } from './features/itineraries/review.routes.js';
import { createEditRequestRouter } from './features/itineraries/editRequests.routes.js';
import { createDailyPlanRouter } from './features/itineraries/dailyPlan.routes.js';
import { createPdfReadRouter } from './features/itineraries/pdfRead.routes.js';
import { constraintsRouter } from './features/constraints/constraints.routes.js';
import ticketRoutes from './features/tickets/ticket.routes.js';
import { trackingRouter } from './features/trip/tracking.routes.js';
import { createGeotagRouter } from './features/trip/geotags.routes.js';
import { createNotificationRouter } from './features/notifications/notification.routes.js';
import pastProjectRoutes from './features/past-projects/past-project.routes.js';
import manifestRoutes from './features/manifest/manifest.routes.js';
import { createTravelSummaryRouter } from './features/manifest/travelSummary.routes.js';
import { accessLogRouter } from './features/access-log/accessLog.routes.js';

export function createApp({
  pool,
  config = loadConfig(),
  repos = { ...createAuthRepos(pool), ...createItineraryRepos(pool) },
  google = createGoogleClient(config.google),
  now,
}) {
  const app = express();
  app.set('trust proxy', 1); // Render sits behind a proxy; needed for req.ip and secure cookies
  app.use(cors({ origin: config.corsOrigins, credentials: true })); // credentials: the session cookie
  app.use(express.json({ limit: '100kb' }));

  // T2 health check (also Render's): proves API -> PostgreSQL works. Stays outside /api/v1.
  app.get('/health', async (_req, res) => {
    const started = Date.now();
    try {
      const { rows } = await pool.query('SELECT 1 AS ok, now() AS db_time');
      res.json({ status: 'ok', db: rows[0].ok === 1 ? 'ok' : 'unexpected', dbTime: rows[0].db_time, latencyMs: Date.now() - started });
    } catch (err) {
      console.error('health check failed:', err.message);
      res.status(503).json({ status: 'error', db: 'unreachable', latencyMs: Date.now() - started });
    }
  });

  // Signed file links (tickets, exports, photos) come before sign-in: the signature is the credential.
  app.use('/api/v1/files', localFilesRouter);
  app.use('/api/v1', auditDenials(pool));   // C10: log every 401 / 403 / 404
  app.use(loadUser({ repos }));             // sets req.user from the session cookie

  // Feature routers, all under /api/v1 (A3 5.1). Each one checks roles and group scope itself.
  app.use('/api/v1', authRoutes({ repos, google, config }));                 // sign-in, /me
  app.use('/api/v1', createGroupsRouter(pool));                              // Home and Groups pages
  app.use('/api/v1', itineraryRoutes({ repos, ...(now ? { now } : {}) }));   // submit + auto-check (US4)
  app.use('/api/v1', createReviewRouter(pool));                              // approve / request changes
  app.use('/api/v1', createEditRequestRouter(pool));                         // rep asks to edit a locked itinerary
  app.use('/api/v1', createDailyPlanRouter(pool));                           // day-by-day plan
  app.use('/api/v1', createPdfReadRouter());                                 // fill the form from a PDF
  app.use('/api/v1/constraints', constraintsRouter);                         // places not allowed (US6)
  app.use('/api/v1', ticketRoutes);                                          // ticket upload and checks (US5)
  app.use('/api/v1', createGeotagRouter(pool));                              // trip mode and geotag photos (US1)
  app.use('/api/v1', trackingRouter);                                        // check-ins, delays, map (US1)
  app.use('/api/v1/notifications', createNotificationRouter(pool));          // the bell
  app.use('/api/v1', pastProjectRoutes);                                     // past projects (US3)
  app.use('/api/v1', manifestRoutes);                                        // Excel manifest (US2)
  app.use('/api/v1', createTravelSummaryRouter(pool));                       // head's travel manifest page
  app.use('/api/v1/access-log', accessLogRouter);                            // refused requests, head only (US7)

  app.use((_req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Not found' } }));

  // One error handler for every feature. A thrown HttpError keeps its status; anything else is a 500.
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'bad_json', message: 'The request body is not valid JSON.' } });
    }
    if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: { code: err.code || 'error', message: err.message, fields: err.fields ?? {} } });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } });
  });

  return app;
}
