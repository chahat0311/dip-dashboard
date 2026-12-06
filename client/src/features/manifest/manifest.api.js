// Travel manifest (US2): the head's summary page and the Excel export job (start, poll, list recent).
import { api } from '../../shared/api.js';

export const getTravelSummary = () => api.get('/travel-summary');
/** from / to: optional YYYY-MM-DD departure dates to include. */
export const startManifestExport = ({ from, to } = {}) => api.post('/exports/manifest', { format: 'xlsx', from: from || undefined, to: to || undefined });
export const getExport = (id) => api.get(`/exports/${id}`);
export const listExports = (limit = 5) => api.get(`/exports?limit=${limit}`);
