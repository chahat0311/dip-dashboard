// Past projects (US3): list with filters and paging, the filter options, and the head's add / edit / delete / import.
import { api, formData } from '../../shared/api.js';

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
  return api.upload(`/past-projects/import${dryRun ? '?dry_run=true' : ''}`, formData({ file }));
}
