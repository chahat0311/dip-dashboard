// FILE: server/src/routes/pastProjects.js
// What it does: re-exports the past-projects router so app.js can mount it under /api/v1.
// Real code: components/c8-past-projects/past-project.controller.js.

// Mount point for the feature.
import pastProjectRoutes from '../components/c8-past-projects/past-project.controller.js';
export default pastProjectRoutes;

/* ---- wiring in your existing src/server.js / app.js ----
import pastProjects from './routes/pastProjects.js';
// after your session, CSRF and access-control middleware (which sets req.user = { id, role, ... }):
app.use('/api/v1', pastProjects);
*/
