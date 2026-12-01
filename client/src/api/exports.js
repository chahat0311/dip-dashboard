import { api } from './http.js';

export const startManifestExport = () => api.post('/exports/manifest', { format: 'xlsx' });
export const getExport = (id) => api.get(`/exports/${id}`);
export const listExports = (limit = 5) => api.get(`/exports?limit=${limit}`);
