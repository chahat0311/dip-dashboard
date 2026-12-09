-- Used by: controllers/editRequests.js and controllers/groups.js (pending request on the group page).

-- A submitted itinerary is locked. The rep asks to edit it with a reason; the committee or Head allows or declines.
-- Allowing sets the itinerary to 'Changes requested', which unlocks the rep's form.
CREATE TABLE IF NOT EXISTS itinerary_edit_requests (
  id            SERIAL PRIMARY KEY,
  itinerary_id  INTEGER NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  reason        TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 5 AND 500),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'allowed', 'declined')),
  requested_by  INTEGER NOT NULL REFERENCES users(id),
  decided_by    INTEGER REFERENCES users(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at    TIMESTAMPTZ
);

-- At most one open request per itinerary.
CREATE UNIQUE INDEX IF NOT EXISTS itinerary_edit_requests_one_open
  ON itinerary_edit_requests (itinerary_id) WHERE status = 'pending';
