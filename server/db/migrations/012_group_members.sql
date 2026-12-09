-- Used by: controllers/groups.js (member lists), services/departures.js (travel manifest), scripts/seed.js.

-- Students in each group, shown on the Groups pages. Members do not sign in; the rep is also on the roster.
CREATE TABLE IF NOT EXISTS group_members (
  id        SERIAL PRIMARY KEY,
  group_id  INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  email     TEXT NOT NULL CHECK (email = lower(email)),
  is_rep    BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (group_id, email)
);
