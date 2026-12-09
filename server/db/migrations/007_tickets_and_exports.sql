-- Used by: components/c4-tickets (tickets, ticket_checks, settings) and components/c9-manifest (export_jobs, delay_reports).

-- Sprint 5b: C4 Ticket Verification (tickets, ticket_checks) and C9 Manifest Export (export_jobs).
-- Assumes existing tables: users(id), itineraries(id), itinerary_legs(id).
-- Applied by `npm run migrate` like every other migration (no BEGIN/COMMIT here: the runner wraps each file).

CREATE TABLE tickets (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  itinerary_id  integer     NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  leg_id        integer              REFERENCES itinerary_legs(id) ON DELETE SET NULL,
  file_key      text        NOT NULL UNIQUE,                 -- random storage key, never the file name
  parsed_json   jsonb       NOT NULL DEFAULT '{}'::jsonb,    -- {train_no,date,time,from_station,to_station,missing[],source,error?}
  parse_status  text        NOT NULL DEFAULT 'queued'
                CHECK (parse_status IN ('queued','needs_confirmation','parsed')),
  review_status text        NOT NULL DEFAULT 'unreviewed'
                CHECK (review_status IN ('unreviewed','flagged','verified')),
  uploaded_by   integer     NOT NULL REFERENCES users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- additions beyond the A3 column list: who verified/flagged, when, and the note or reason
  reviewed_by   integer              REFERENCES users(id),
  reviewed_at   timestamptz,
  review_note   text
);

-- one ticket per leg; "Replace ticket" deletes the old row in the same transaction as the insert
CREATE UNIQUE INDEX tickets_one_per_leg ON tickets (leg_id) WHERE leg_id IS NOT NULL;
CREATE INDEX tickets_itinerary_idx      ON tickets (itinerary_id);
CREATE INDEX tickets_review_idx         ON tickets (review_status, id DESC);

CREATE TABLE ticket_checks (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id   integer     NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  rule_code   text        NOT NULL,   -- DATE_MATCH, TIME_MATCH, FROM_STATION_MATCH, TO_STATION_MATCH, TRAIN_NO_MATCH,
                                      -- CONNECTION_ORDER, LAYOVER_MIN, LEG_MATCH, MANUAL_FLAG
  field       text        NOT NULL,   -- date, time, from_station, to_station, train_no, layover_prev, layover_next, leg, manual
  expected    text,
  found       text,
  flag_level  text        NOT NULL CHECK (flag_level IN ('ok','red')),
  checked_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_checks_ticket_idx ON ticket_checks (ticket_id);

CREATE TABLE export_jobs (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requested_by integer     NOT NULL REFERENCES users(id),
  format       text        NOT NULL CHECK (format IN ('pdf','xlsx')),
  from_date    date,
  to_date      date,
  status       text        NOT NULL DEFAULT 'queued'
               CHECK (status IN ('queued','running','ready','failed')),
  file_key     text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  generated_at timestamptz,
  error        text                                   -- addition: last failure message for the Ops page
);
CREATE INDEX export_jobs_requester_idx ON export_jobs (requested_by, created_at DESC);


-- Read by the ticket connection check (c4.deps.js): committee-set rules such as min_transit_minutes.
-- No row means the 30-minute default.
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Read by the manifest export. S1.1 (tracking, migration 008) writes to it; created here because the
-- manifest needs it first. Same columns as 008 plus an optional leg_id; 008 uses IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS delay_reports (
  id         BIGSERIAL PRIMARY KEY,
  group_id   BIGINT NOT NULL REFERENCES groups(id),
  leg_id     INTEGER REFERENCES itinerary_legs(id) ON DELETE SET NULL,
  minutes    INTEGER NOT NULL CHECK (minutes BETWEEN 0 AND 1440),   -- 0 = back on time
  note       TEXT,
  posted_by  BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS delay_reports_group_time_idx ON delay_reports (group_id, created_at DESC);
