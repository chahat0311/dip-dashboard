-- Used by: controllers/geotags.js (trip mode switch, geotag photos) and controllers/groups.js (geotags today).

-- Trip mode: the head switches it on while groups are travelling. Reps then post check-ins and
-- 3 geotagged photos a day. Stored in the settings table (created in 007).
INSERT INTO settings (key, value) VALUES ('trip_mode', '{"on": false}') ON CONFLICT (key) DO NOTHING;

-- A geotag is a check-in with a photo stamped with its coordinates and time.
-- (S7.4 adds photo_key too; IF NOT EXISTS keeps both migrations safe in either order.)
ALTER TABLE checkins ADD COLUMN IF NOT EXISTS photo_key TEXT;
ALTER TABLE checkins ADD COLUMN IF NOT EXISTS accuracy_m INTEGER CHECK (accuracy_m IS NULL OR accuracy_m >= 0);
CREATE INDEX IF NOT EXISTS checkins_group_photos_idx ON checkins (group_id, taken_at DESC) WHERE photo_key IS NOT NULL;
