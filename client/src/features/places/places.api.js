// Places not allowed (US6 constraints): list, add, edit, allow again, and read a restriction's history.
import { api } from '../../shared/api.js';

export const listRestrictions = (all = false) => api.get(all ? '/constraints' : '/constraints?active=true');
export const addRestriction = (body) => api.post('/constraints', body);
export const editRestriction = (id, body) => api.patch(`/constraints/${id}`, body);
export const liftRestriction = (id) => api.post(`/constraints/${id}/withdraw`, { reason: 'Allowed again from the Places page' });
export const restrictionLog = (id) => api.get(`/constraints/${id}/log`);
export const restrictionImpacts = (id) => api.get(`/constraints/${id}/impacts`);
