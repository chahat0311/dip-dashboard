// FILE: server/src/app.js
// What it does: builds the Express application: middleware, every feature router, 404 and error handling.
// Called by: index.js (real server) and the tests (with fake repos / clock).
// Request flow for /api/v1/...:
//   CORS + JSON body -> signed file links -> access-denial logging -> loadUser (session cookie -> req.user)
//   -> feature routers (each checks role and group scope itself) -> 404 -> error handler.
// Where each feature lives:
//   auth/sign-in ............ authController.js           itineraries ........ itineraryController.js
//   committee review ........ controllers/reviewController.js
//   tickets + manifest ...... routes/sprint5b.js -> components/c4-tickets, components/c9-manifest
//   constraints ............. controllers/constraints.js  tracking ........... controllers/tracking.js
//   notifications ........... components/c7-notifications  past projects ...... components/c8-past-projects
//   groups/home, edit requests, daily plan, PDF read, travel summary, geotags, access log -> controllers/*.js

import express from 'express';
import cors from 'cors';
import { authRoutes, createAuthRepos, createGoogleClient, loadConfig, loadUser } from './authController.js';
import { createItineraryRepos, itineraryRoutes } from './itineraryController.js';
import { auditDenials } from './middleware/accessControl.js';
import { createReviewRouter } from './controllers/reviewController.js';
import { localFilesRouter } from './services/storage.js';
import sprint5b from './routes/sprint5b.js';
import { constraintsRouter } from './controllers/constraints.js';
import { trackingRouter } from './controllers/tracking.js';
import { createNotificationRouter } from './components/c7-notifications/index.js';
import pastProjects from './routes/pastProjects.js';
import { createGroupsRouter } from './controllers/groups.js';
import { createEditRequestRouter } from './controllers/editRequests.js';
import { createDailyPlanRouter } from './controllers/dailyPlan.js';
import { createPdfReadRouter } from './controllers/pdfRead.js';
import { createTravelSummaryRouter } from './controllers/travelSummary.js';
import { createGeotagRouter } from './controllers/geotags.js';
import { createAccessLogRouter } from './controllers/accessLog.js';

// Build the Express app. The pool, repositories, Google client and clock are injected
// so tests can pass fakes and run without a database or a network.
export function createApp({
  pool,
  config = loadConfig(),
  repos = { ...createAuthRepos(pool), ...createItineraryRepos(pool) },
  google = createGoogleClient(config.google),
  now,
}) {
  const app = express();
  app.set('trust proxy', 1); // Render sits behind a proxy; needed for req.ip and secure cookies

  // credentials: true lets the browser send the session cookie from the React app.
  // Global middleware: allow the React site (config.corsOrigins) to call us with cookies, and parse JSON bodies up to 100 KB.
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '100kb' }));

  // T2 walking skeleton: proves React -> Express -> Postgres end to end.
  app.get('/health', async (_req, res) => {
    const started = Date.now();
    try {
      const { rows } = await pool.query('SELECT 1 AS ok, now() AS db_time');
      res.json({
        status: 'ok',
        db: rows[0].ok === 1 ? 'ok' : 'unexpected',
        dbTime: rows[0].db_time,
        latencyMs: Date.now() - started,
      });
    } catch (err) {
      console.error('health check failed:', err.message);
      res.status(503).json({ status: 'error', db: 'unreachable', latencyMs: Date.now() - started });
    }
  });

  // A3: every API route is versioned under /api/v1. /health stays at the root for Render's health check.
  // Signed file links (tickets, exports) go before sign-in: the signature is the credential.
  // Order matters below: Express runs middleware top to bottom.
  app.use('/api/v1/files', localFilesRouter);
  app.use('/api/v1', auditDenials(pool));                                         // S7.2: log 401/403/404
  app.use(loadUser({ repos }));
  app.use('/api/v1/notifications', createNotificationRouter(pool));                 // N1 (needs req.user, so after loadUser)
  app.use('/api/v1', authRoutes({ repos, google, config }));                     // S7.1
  app.use('/api/v1', itineraryRoutes({ repos, ...(now ? { now } : {}) }));        // S4.1, S4.2
  app.use('/api/v1', createReviewRouter(pool));                                  // S4.3
  app.use('/api/v1', sprint5b);                                                  // S5.1, S5.2, S2.1
  app.use('/api/v1/constraints', constraintsRouter);                             // S6.1
  app.use('/api/v1', createGroupsRouter(pool));                                   // Home and Groups pages
  app.use('/api/v1', createEditRequestRouter(pool));                              // Itinerary edit requests
  app.use('/api/v1', createDailyPlanRouter(pool));                                // Day-by-day plan
  app.use('/api/v1', createPdfReadRouter());                                      // Read a PDF into the itinerary form
  app.use('/api/v1', createTravelSummaryRouter(pool));                            // Head's travel manifest page
  app.use('/api/v1', createGeotagRouter(pool));                                   // Trip mode and geotag photos
  app.use('/api/v1', pastProjects);                                              // S3.1
  app.use('/api/v1', trackingRouter);                                            // S1.1, S1.2
  app.use('/api/v1', createAccessLogRouter(pool));                                // US7 access log (Head only)

  // Nothing above matched: reply with a JSON 404.
  app.use((_req, res) => {
    res.status(404).json({ error: { code: 'not_found', message: 'Not found' } });
  });

  // Express 5 sends errors thrown in async handlers here.
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'bad_json', message: 'The request body is not valid JSON.' } });
    }
    // Errors that carry their own HTTP status (e.g. an HttpError(403, 'FORBIDDEN', ...)) keep it.
    if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({
        error: { code: err.code || 'error', message: err.message, fields: err.fields ?? err.details ?? {} },
      });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } });
  });

  return app;
}
