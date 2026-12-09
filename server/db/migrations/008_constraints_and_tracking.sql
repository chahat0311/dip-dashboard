-- Used by: controllers/constraints.js (constraints, change log) and controllers/tracking.js (checkins, delay_reports).

-- S6.1 (C6 Constraints) and S1.1 / S1.2 (C5 Tracking) (Tamanna).
-- admin_action_log and delay_reports may already exist (migrations 006 and 007 create the same tables).

CREATE TABLE IF NOT EXISTS admin_action_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    BIGINT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  detail      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE constraints (
  id           BIGSERIAL PRIMARY KEY,
  state        TEXT NOT NULL,
  city         TEXT,
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  reason       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
  set_by       BIGINT NOT NULL REFERENCES users(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  withdrawn_at TIMESTAMPTZ,
  withdrawn_by BIGINT REFERENCES users(id),
  CHECK (end_date >= start_date)
);
CREATE INDEX constraints_active_idx ON constraints (status, start_date, end_date);

CREATE TABLE constraint_change_log (
  id            BIGSERIAL PRIMARY KEY,
  constraint_id BIGINT NOT NULL REFERENCES constraints(id),
  action        TEXT NOT NULL CHECK (action IN ('created', 'edited', 'withdrawn')),
  changed_by    BIGINT NOT NULL REFERENCES users(id),
  changes       JSONB NOT NULL DEFAULT '{}',
  note          TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX constraint_change_log_idx ON constraint_change_log (constraint_id, created_at);

CREATE TABLE checkins (
  id          BIGSERIAL PRIMARY KEY,
  group_id    BIGINT NOT NULL REFERENCES groups(id),
  kind        TEXT NOT NULL CHECK (kind IN ('Departure', 'Connection', 'Arrival', 'Scheduled')),
  latitude    NUMERIC(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude   NUMERIC(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  place_label TEXT,
  taken_at    TIMESTAMPTZ NOT NULL,
  posted_by   BIGINT NOT NULL REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX checkins_group_time_idx ON checkins (group_id, taken_at DESC);

CREATE TABLE IF NOT EXISTS delay_reports (
  id         BIGSERIAL PRIMARY KEY,
  group_id   BIGINT NOT NULL REFERENCES groups(id),
  minutes    INTEGER NOT NULL CHECK (minutes BETWEEN 0 AND 1440),
  note       TEXT,
  posted_by  BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delay_reports_group_time_idx ON delay_reports (group_id, created_at DESC);
