-- Used by: controllers/reviewController.js, controllers/groups.js (latest comment) and the audit writers.

-- S4.3 / S7.2 (Chirag): review comments, and the admin action log the decision endpoint writes to.
-- access_log is NOT created here: migration 005 owns it (it already has the status column auditDenials uses).
CREATE TABLE IF NOT EXISTS review_comments (
  id BIGSERIAL PRIMARY KEY,
  itinerary_id INTEGER NOT NULL REFERENCES itineraries(id),
  author_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL CHECK (length(trim(body)) > 0),
  decision TEXT CHECK (decision IN ('approve', 'request_changes')),
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Shared with S6.1 (constraints). Same definition in both migrations; whichever runs first creates it.
CREATE TABLE IF NOT EXISTS admin_action_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    BIGINT NOT NULL,
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT NOT NULL,
  detail      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
