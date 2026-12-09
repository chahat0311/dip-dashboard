-- Used by: itineraryController.js + autoCheck.js (stays) and controllers/dailyPlan.js (plan days/tasks).

-- Itinerary part 2: where the group stays (checked against the travel legs).
CREATE TABLE IF NOT EXISTS itinerary_stays (
  id             SERIAL PRIMARY KEY,
  itinerary_id   INTEGER NOT NULL REFERENCES itineraries(id) ON DELETE CASCADE,
  seq            INTEGER NOT NULL,
  name           TEXT NOT NULL,
  state          TEXT NOT NULL,
  city           TEXT NOT NULL,
  address        TEXT,
  location_link  TEXT CHECK (location_link IS NULL OR location_link ~* '^https?://'),
  check_in       DATE NOT NULL,
  check_out      DATE NOT NULL,
  UNIQUE (itinerary_id, seq)
);

-- Itinerary part 3: the day-by-day plan. Not checked and not part of the approval; the rep keeps it up to date.
CREATE TABLE IF NOT EXISTS group_plan_days (
  id        SERIAL PRIMARY KEY,
  group_id  INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  day_date  DATE NOT NULL,
  title     TEXT,
  UNIQUE (group_id, day_date)
);
CREATE TABLE IF NOT EXISTS group_plan_tasks (
  id              SERIAL PRIMARY KEY,
  day_id          INTEGER NOT NULL REFERENCES group_plan_days(id) ON DELETE CASCADE,
  seq             INTEGER NOT NULL,
  at_time         TEXT CHECK (at_time IS NULL OR at_time ~ '^\d{2}:\d{2}$'),
  title           TEXT NOT NULL,
  place           TEXT,
  location_link   TEXT CHECK (location_link IS NULL OR location_link ~* '^https?://'),
  transport_mode  TEXT
);
