// FILE: server/src/routes/sprint5b.js
// What it does: combines the tickets router (c4) and manifest router (c9) into one router mounted by app.js
// under /api/v1. The block comment at the bottom is old wiring notes; app.js already does this.

// Single mount point for the Sprint 5b routes.
import express from 'express';
import ticketRoutes from '../components/c4-tickets/ticket.controller.js';
import manifestRoutes from '../components/c9-manifest/manifest.controller.js';

const router = express.Router();
router.use(ticketRoutes);
router.use(manifestRoutes);
export default router;

/* ---- wiring in your existing src/server.js / app.js ----

import { localFilesRouter } from './services/storage.js';
import { initBoss } from './jobs/boss.js';
import sprint5b from './routes/sprint5b.js';

await initBoss();                                   // API only enqueues; falls back to inline if pg-boss is down

// signed file links: BEFORE session/auth middleware (the signature is the credential). Local storage driver only.
app.use('/api/v1/files', localFilesRouter);

// ... your session, CSRF, C10 access-control middleware (sets req.user) ...

app.use('/api/v1', sprint5b);                       // after auth/CSRF, before your error handler
*/
