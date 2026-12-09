// FILE: client/src/api/pastProjects.js  (API calls for the Past projects archive)
// Server: server/src/components/c8-past-projects/past-project.controller.js.
// Used by: pages/past-projects/PastProjectsPage.jsx, ProjectDialog.jsx, ImportPanel.jsx.

import { api } from './http.js';

// Build the query string from the chosen filters, sort and page cursor.
export function listProjects({ year, group, theme, sort, cursor, limit = 50 } = {}) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (year) qs.set('year', year);
  if (group) qs.set('group', group);
  if (theme) qs.set('theme', theme);
  if (sort) qs.set('sort', sort);
  if (cursor) qs.set('cursor', cursor);
  return api.get(`/past-projects?${qs}`);
}

export const getFilters = () => api.get('/past-projects/filters');
export const createProject = (body) => api.post('/past-projects', body);
export const updateProject = (id, body) => api.patch(`/past-projects/${id}`, body);
export const deleteProject = (id) => api.delete(`/past-projects/${id}`);

/** dryRun = true: the server reports what would change and rolls everything back. */
export function importProjects(file, { dryRun } = {}) {
  const form = new FormData();
  form.append('file', file);
  return api.upload(`/past-projects/import${dryRun ? '?dry_run=true' : ''}`, form);
}
