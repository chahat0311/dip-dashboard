-- Used by: services/constraintImpact.js (writes) and controllers/constraints.js (reads impacts/notices).

-- S6.2 (Chirag): impact flags and in-app notices. Needs 005 (users/itineraries) and 008 (constraints, constraint_change_log).
CREATE TABLE constraint_impacts (
  constraint_id BIGINT NOT NULL REFERENCES constraints(id),
  itinerary_id INTEGER NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  active BOOLEAN NOT NULL,
  reason TEXT NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (constraint_id, itinerary_id)
);

-- One in-app notice per recipient and itinerary for each actual constraint change.
CREATE TABLE constraint_notifications (
  id BIGSERIAL PRIMARY KEY,
  change_id BIGINT NOT NULL REFERENCES constraint_change_log(id),
  itinerary_id INTEGER NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (change_id, itinerary_id, user_id)
);
CREATE INDEX constraint_notifications_user_idx ON constraint_notifications(user_id, id DESC);
