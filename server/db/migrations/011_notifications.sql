-- Used by: components/c7-notifications (the bell). The trigger below also writes rows when an itinerary is decided.

-- N1 / A3 Figure 4 (C7): in-app Notification. Additive only: one new table, no existing table is touched.
-- Re-runnable (IF NOT EXISTS) so CI's "db:setup twice" step stays green.
-- Numbered 011: 009 is past projects and 010 is S6.2.
CREATE TABLE IF NOT EXISTS notifications (
  id            BIGSERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (length(trim(kind)) > 0),     -- e.g. itinerary_approved, ticket_flagged
  subject_type  TEXT,                                             -- what the notice is about, e.g. itinerary, ticket
  subject_id    BIGINT,                                           -- id of that thing (NULL if there is none)
  body          TEXT NOT NULL CHECK (length(trim(body)) > 0),
  read_at       TIMESTAMPTZ,                                      -- NULL = unread
  emailed_at    TIMESTAMPTZ,                                      -- set by the C7 email job (A3 5.2); NULL = not emailed
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Newest-first list for one user.
CREATE INDEX IF NOT EXISTS notifications_user_created_idx ON notifications (user_id, created_at DESC, id DESC);
-- Unread badge count stays cheap.
CREATE INDEX IF NOT EXISTS notifications_user_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

-- Demo event (US4): tell the group's Rep when a reviewer decides on their itinerary.
-- A trigger keeps this feature out of the existing review code: no existing file needs to change.
CREATE OR REPLACE FUNCTION notify_itinerary_decision() RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('Approved', 'Changes requested') THEN
    INSERT INTO notifications (user_id, kind, subject_type, subject_id, body)
    SELECT u.id,
           CASE NEW.status WHEN 'Approved' THEN 'itinerary_approved' ELSE 'itinerary_changes_requested' END,
           'itinerary', NEW.id,
           CASE NEW.status
             WHEN 'Approved' THEN format('Your itinerary (version %s) was approved.', NEW.version)
             ELSE format('Changes requested on your itinerary (version %s). See the reviewer comments.', NEW.version)
           END
      FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.group_id = NEW.group_id AND r.code = 'rep';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS itineraries_notify_decision ON itineraries;
CREATE TRIGGER itineraries_notify_decision
  AFTER UPDATE OF status ON itineraries
  FOR EACH ROW EXECUTE FUNCTION notify_itinerary_decision();
