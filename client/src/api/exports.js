// FILE: client/src/api/exports.js  (API calls for the Excel travel manifest)
// Server: server/src/components/c9-manifest/manifest.controller.js. Used by pages/manifest/ManifestPage.jsx.

import { api } from './http.js';

/** from / to: optional YYYY-MM-DD departure dates to include. */
export const startManifestExport = ({ from, to } = {}) => api.post('/exports/manifest', { format: 'xlsx', from: from || undefined, to: to || undefined });
export const getExport = (id) => api.get(`/exports/${id}`);
export const listExports = (limit = 5) => api.get(`/exports?limit=${limit}`);
