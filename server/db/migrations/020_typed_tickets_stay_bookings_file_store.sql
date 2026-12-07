-- 1. Files can be kept in the database (STORAGE_DRIVER=db), so ticket PDFs, exports and geotag photos survive
--    a restart on hosts whose disk is wiped (Render's free plan).
CREATE TABLE IF NOT EXISTS stored_files (
  key           TEXT PRIMARY KEY,
  content       BYTEA NOT NULL,
  content_type  TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. A ticket can be typed in by the rep instead of uploaded, so it may have no file.
ALTER TABLE tickets ALTER COLUMN file_key DROP NOT NULL;

-- 3. Stay bookings: after approval the rep submits each stay's booking reference (and optionally its
--    confirmation PDF); the committee verifies it or sends it back. Moves to a new itinerary version with
--    its stay, like tickets do.
CREATE TABLE IF NOT EXISTS stay_bookings (
  id             SERIAL PRIMARY KEY,
  itinerary_id   INTEGER NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  stay_seq       INTEGER NOT NULL,
  booking_ref    TEXT NOT NULL CHECK (length(trim(booking_ref)) BETWEEN 2 AND 60),
  note           TEXT,
  file_key       TEXT,
  review_status  TEXT NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed', 'verified', 'flagged')),
  review_note    TEXT,
  submitted_by   INTEGER NOT NULL REFERENCES users(id),
  reviewed_by    INTEGER REFERENCES users(id),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at    TIMESTAMPTZ,
  UNIQUE (itinerary_id, stay_seq)
);
