// Sign-in calls (S7.1): which options the server offers, Google start link, test-account login, sign out, who am I.
import { api } from '../../shared/api.js';

export const googleStartUrl = api.url('/auth/google/start');
export const authConfig = () => api.get('/auth/config');
export const me = () => api.get('/me');
export const devLogin = (email) => api.post('/auth/dev-login', { email });
export const logout = () => api.post('/auth/logout');
