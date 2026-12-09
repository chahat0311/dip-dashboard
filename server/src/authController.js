// FILE: server/src/authController.js  (feature: sign-in, sessions, "who am I")
// Data in:  Google OAuth (accounts.google.com, oauth2.googleapis.com) or the dev/demo email login.
// DB tables: roster_entries (who is allowed in, with role + group), users, roles, groups,
//            sessions (hashed session tokens), access_log (failed sign-ins).
// Data out: the dip_session cookie, and GET /api/v1/me which the React app (client/src/App.jsx)
//           calls on load to decide which pages and menu items to show.
// Mounted by app.js: loadUser() runs on every request; authRoutes() serves the /auth/* and /me routes.

// S7.1: a roster member signs in with Google; a non-roster account sees Account error.
// A3 endpoints: GET /auth/google/start, GET /auth/google/callback, POST /auth/logout, GET /me,
// plus GET /auth/config (which sign-in options exist) and a dev-only login for local testing.
import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';

// ---------- Settings ----------

// Read sign-in settings from environment variables (CLIENT_URL, CORS_ORIGIN, GOOGLE_*, DEV_LOGIN,
// DEMO_LOGIN, SESSION_HOURS) into one object. Tests pass their own env object.
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const googleClientId = env.GOOGLE_CLIENT_ID || '';
  const googleClientSecret = env.GOOGLE_CLIENT_SECRET || '';
  return {
    production,
    clientUrl: (env.CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, ''),
    corsOrigins: (env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((o) => o.trim()).filter(Boolean),
    google: {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      redirectUri: env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/v1/auth/google/callback',
      enabled: Boolean(googleClientId && googleClientSecret),
    },
    // Email login with a roster address, for testing without Google keys: on locally with DEV_LOGIN=true.
    // In production it stays off unless DEMO_LOGIN=true, for a demo site that holds test data only.
    demo: production && env.DEMO_LOGIN === 'true',
    devLogin: (env.DEV_LOGIN === 'true' && !production) || (production && env.DEMO_LOGIN === 'true'),
    sessionHours: Number(env.SESSION_HOURS) || 12,
  };
}

// ---------- Google (OAuth 2.0 / OpenID Connect, authorization code flow) ----------
// The code is exchanged server to server over HTTPS and the profile comes straight from Google,
// so the email can be trusted without an extra library.

export function createGoogleClient({ clientId, clientSecret, redirectUri, enabled }, fetchImpl = fetch) {
  return {
    enabled,
    // Step 1 of the Google flow: the URL we redirect the browser to. `state` protects against forged callbacks.
    authUrl(state) {
      const params = new URLSearchParams({
        client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
        scope: 'openid email profile', state, prompt: 'select_account',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
    },
    // Step 2: swap the one-time code for an access token, then ask Google who the person is.
    async fetchProfile(code) {
      const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code',
        }),
      });
      if (!tokenRes.ok) throw new Error(`Google token exchange failed (${tokenRes.status})`);
      const { access_token: accessToken } = await tokenRes.json();
      const infoRes = await fetchImpl('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!infoRes.ok) throw new Error(`Google userinfo failed (${infoRes.status})`);
      const info = await infoRes.json();
      return {
        sub: info.sub,
        email: String(info.email || '').toLowerCase(),
        emailVerified: info.email_verified === true,
        name: info.name || info.email,
      };
    },
  };
}

// ---------- Sessions and cookies ----------
// Only a SHA-256 hash of the session token is stored in the database, never the token itself.

const SESSION_COOKIE = 'dip_session';
const STATE_COOKIE = 'dip_oauth_state';
const newToken = () => randomBytes(32).toString('hex');
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

// Turn the raw "a=1; b=2" Cookie header into { a: '1', b: '2' }.
function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[key] = part.slice(i + 1).trim();
    }
  }
  return out;
}

// In production the API and the web app are on different onrender.com hosts, which browsers
// treat as different sites, so the cookie must be SameSite=None; Secure there.
function cookieOptions(config, maxAgeMs) {
  return {
    httpOnly: true,
    secure: config.production,
    sameSite: config.production ? 'none' : 'lax',
    path: '/',
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

// ---------- Database queries ----------

// All SQL used by sign-in. Grouped by table so app.js/tests can swap in fakes.
export function createAuthRepos(pool) {
  return {
    roster: {
      async findActive(email) {
        const { rows } = await pool.query(
          'SELECT email, role_id, group_id FROM roster_entries WHERE email = $1 AND active',
          [email.toLowerCase()],
        );
        return rows[0] || null;
      },
    },
    users: {
      // The roster is the source of truth for role and group, so they are copied on every sign-in.
      async upsertFromRoster(entry, { name, googleSub }) {
        const { rows } = await pool.query(
          `INSERT INTO users (email, name, role_id, group_id, google_sub, last_login_at)
           VALUES ($1, $2, $3, $4, $5, now())
           ON CONFLICT (email) DO UPDATE
             SET role_id = EXCLUDED.role_id,
                 group_id = EXCLUDED.group_id,
                 google_sub = COALESCE(EXCLUDED.google_sub, users.google_sub),
                 last_login_at = now()
           RETURNING id`,
          [entry.email, name || entry.email, entry.role_id, entry.group_id, googleSub || null],
        );
        return rows[0].id;
      },
    },
    sessions: {
      async create(id, userId, hours) {
        await pool.query(
          'INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))',
          [id, userId, hours],
        );
      },
      // The signed-in user, or null if the session is missing, expired, or the person is off the roster.
      async findUser(id) {
        const { rows } = await pool.query(
          `UPDATE sessions s SET last_seen_at = now()
             FROM users u
             JOIN roles r ON r.id = u.role_id
             LEFT JOIN groups g ON g.id = u.group_id
             JOIN roster_entries re ON re.email = u.email AND re.active
            WHERE s.id = $1 AND s.user_id = u.id AND s.expires_at > now()
           RETURNING u.id, u.email, u.name, r.code AS role, u.group_id, g.code AS group_code, g.title AS group_title`,
          [id],
        );
        return rows[0] || null;
      },
      async remove(id) {
        await pool.query('DELETE FROM sessions WHERE id = $1', [id]);
      },
    },
    accessLog: {
      async record({ userId = null, email = null, method, path, reason, ip }) {
        await pool.query(
          'INSERT INTO access_log (user_id, email, method, path, reason, ip) VALUES ($1, $2, $3, $4, $5, $6)',
          [userId, email, method, path, reason, ip],
        );
      },
    },
  };
}

// ---------- Middleware ----------

// Loads req.user from the session cookie on every request. Does not block anything by itself.
export function loadUser({ repos }) {
  return async (req, _res, next) => {
    req.user = null;
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) req.user = await repos.sessions.findUser(hashToken(token));
    if (req.user) req.user.groupId = req.user.group_id; // some teammates' code reads groupId
    next();
  };
}

// Route guard: 401 JSON if no one is signed in. The client treats this as "session expired".
export function requireUser(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: { code: 'not_signed_in', message: 'Please sign in again.' } });
  }
  next();
}

// ---------- Routes ----------

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function authRoutes({ repos, google, config }) {
  const router = Router();

  // Roster check, user upsert and session cookie. Returns false if the email is not on the roster.
  async function signIn(req, res, { email, name, googleSub }) {
    const entry = await repos.roster.findActive(email);
    if (!entry) {
      await repos.accessLog.record({ email, method: req.method, path: req.path, reason: 'not_on_roster', ip: req.ip });
      return false;
    }
    const userId = await repos.users.upsertFromRoster(entry, { name, googleSub });
    const token = newToken();
    await repos.sessions.create(hashToken(token), userId, config.sessionHours);
    res.cookie(SESSION_COOKIE, token, cookieOptions(config, config.sessionHours * 3600 * 1000));
    return true;
  }

  // GET /auth/config - tells the login page which buttons to show (Google, email login, demo note).
  router.get('/auth/config', (_req, res) => {
    res.json({ google: google.enabled, devLogin: config.devLogin, demo: Boolean(config.demo) });
  });

  // GET /auth/google/start - remember a random state in a short-lived cookie, then send the browser to Google.
  router.get('/auth/google/start', (_req, res) => {
    if (!google.enabled) return res.redirect(`${config.clientUrl}/account-error?reason=google_not_configured`);
    const state = newToken();
    res.cookie(STATE_COOKIE, state, { ...cookieOptions(config, 10 * 60 * 1000), sameSite: 'lax' });
    res.redirect(google.authUrl(state));
  });

  // GET /auth/google/callback - Google sends the browser back here with ?code&state.
  // Checks: no error, state matches our cookie, Google profile is fetched, email is verified,
  // email is on the roster. Success -> session cookie + redirect to the app; failure -> /account-error page.
  router.get('/auth/google/callback', async (req, res) => {
    const fail = (reason) => res.redirect(`${config.clientUrl}/account-error?reason=${reason}`);
    const { code, state, error } = req.query;
    const expected = parseCookies(req.headers.cookie)[STATE_COOKIE];
    res.clearCookie(STATE_COOKIE, { ...cookieOptions(config), sameSite: 'lax' });

    if (error) return fail('cancelled');
    if (typeof code !== 'string' || typeof state !== 'string' || !expected || state !== expected) {
      return fail('invalid_state');
    }
    let profile;
    try {
      profile = await google.fetchProfile(code);
    } catch (err) {
      console.error('google sign-in failed:', err.message);
      return fail('google_error');
    }
    if (!profile.emailVerified || !EMAIL.test(profile.email)) return fail('email_not_verified');

    const ok = await signIn(req, res, { email: profile.email, name: profile.name, googleSub: profile.sub });
    return ok ? res.redirect(`${config.clientUrl}/`) : fail('not_on_roster');
  });

  // Local testing, or a demo site with DEMO_LOGIN=true: sign in as a roster email.
  router.post('/auth/dev-login', async (req, res) => {
    if (!config.devLogin) return res.status(404).json({ error: { code: 'not_found', message: 'Not found' } });
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!EMAIL.test(email)) {
      return res.status(422).json({ error: { code: 'validation', message: 'Enter an email address.' } });
    }
    const ok = await signIn(req, res, { email, name: email, googleSub: null });
    if (!ok) {
      return res.status(403).json({ error: { code: 'not_on_roster', message: 'This account is not on the DIP roster.' } });
    }
    res.status(204).end();
  });

  // POST /auth/logout - delete the session row and clear the cookie.
  router.post('/auth/logout', async (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (!token) return res.status(401).json({ error: { code: 'not_signed_in', message: 'Not signed in' } });
    await repos.sessions.remove(hashToken(token));
    res.clearCookie(SESSION_COOKIE, cookieOptions(config));
    res.status(204).end();
  });

  // Current user, role and group scope (A3: drives the sidebar and hidden controls).
  router.get('/me', requireUser, (req, res) => {
    const u = req.user;
    res.json({
      id: u.id, email: u.email, name: u.name, role: u.role, group_id: u.group_id,
      group: u.group_id ? { id: u.group_id, code: u.group_code, title: u.group_title } : null,
    });
  });

  return router;
}
