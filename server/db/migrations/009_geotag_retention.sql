-- S7.4 (US7, C11 Backup and Retention): geotag data is kept from February to April and purged in May.
-- Written in the safe style: re-running this file changes nothing.

-- Photo object key for a check-in (filled in later by S1.3, geotagged photos). The purge deletes the file too.
ALTER TABLE checkins ADD COLUMN IF NOT EXISTS photo_key TEXT;

-- Lets the purge find old geotags quickly.
CREATE INDEX IF NOT EXISTS checkins_taken_at_idx ON checkins (taken_at);

-- A3 RetentionRun: one row per purge, so the Head can check that US7 is being met.
CREATE TABLE IF NOT EXISTS retention_runs (
  id               BIGSERIAL PRIMARY KEY,
  kind             TEXT NOT NULL DEFAULT 'geotag_purge' CHECK (kind IN ('geotag_purge')),
  trigger          TEXT NOT NULL CHECK (trigger IN ('scheduled', 'manual')),
  season_year      INTEGER NOT NULL,
  cutoff           TIMESTAMPTZ NOT NULL,
  status           TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  checkins_deleted INTEGER NOT NULL DEFAULT 0,
  photos_deleted   INTEGER NOT NULL DEFAULT 0,
  photos_failed    INTEGER NOT NULL DEFAULT 0,
  started_by       INTEGER REFERENCES users(id) ON DELETE SET NULL,
  started_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at      TIMESTAMPTZ,
  error            TEXT
);
CREATE INDEX IF NOT EXISTS retention_runs_started_idx ON retention_runs (started_at DESC);

-- At most one automatic May purge per year (a failed one may be retried).
CREATE UNIQUE INDEX IF NOT EXISTS retention_runs_one_scheduled_per_year
  ON retention_runs (kind, season_year)
  WHERE trigger = 'scheduled' AND status IN ('running', 'done');
