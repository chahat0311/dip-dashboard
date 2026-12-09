-- Used by: authController.js (sessions), middleware/accessControl.js + controllers/accessLog.js (access_log),
-- itineraryController.js (auto_check_results).

-- S7.1 and S4.2 (Navreet): sign-in sessions, the access log, and auto-check results.

-- S7.1: sign-in sessions and the access log (A3 C1, C10).
-- A3 keeps sessions in Redis; this release has no Redis, so they live in Postgres.
-- Only a SHA-256 hash of the session token is stored, never the token itself.
CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,                 -- sha256(token), hex
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at    TIMESTAMPTZ NOT NULL,
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX sessions_user_id_idx ON sessions(user_id);
CREATE INDEX sessions_expires_at_idx ON sessions(expires_at);

-- US7: refused sign-ins and out-of-scope requests. S7.1 writes 'not_on_roster';
-- S7.2 (route checks) adds denied requests with their HTTP status. This is the one shared definition:
-- later migrations must not create access_log again.
CREATE TABLE access_log (
  id         BIGSERIAL PRIMARY KEY,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  email      TEXT,
  method     TEXT,
  path       TEXT,
  status     INTEGER,
  reason     TEXT NOT NULL,
  ip         TEXT
);

CREATE INDEX access_log_at_idx ON access_log(at);

-- S4.2: AutoCheckResult (A3 Figure 4, C2), one row per rule (and per leg where the rule is per leg).
CREATE TABLE auto_check_results (
  id            SERIAL PRIMARY KEY,
  itinerary_id  INTEGER NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  rule          TEXT NOT NULL,
  field         TEXT,                 -- the form field a failure points at, e.g. from_station
  leg_seq       SMALLINT,             -- which leg, or NULL for whole-itinerary rules
  passed        BOOLEAN NOT NULL,
  reason        TEXT NOT NULL,
  checked_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX auto_check_results_itinerary_id_idx ON auto_check_results(itinerary_id);
