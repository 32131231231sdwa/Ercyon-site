CREATE TABLE calendar_by_season (
  id INTEGER PRIMARY KEY CHECK (id IN (1, 2)),
  base_year INTEGER NOT NULL DEFAULT 1601,
  accumulated_ms INTEGER NOT NULL DEFAULT 0,
  anchor_ms INTEGER,
  running INTEGER NOT NULL DEFAULT 0 CHECK (running IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  last_update_id INTEGER
);

INSERT INTO calendar_by_season (id, base_year, accumulated_ms, anchor_ms, running, version, updated_at, last_update_id)
SELECT id, base_year, accumulated_ms, anchor_ms, running, version, updated_at, last_update_id FROM calendar;
INSERT INTO calendar_by_season (id, base_year) VALUES (2, 1901);
DROP TABLE calendar;
ALTER TABLE calendar_by_season RENAME TO calendar;

ALTER TABLE applications ADD COLUMN season TEXT NOT NULL DEFAULT 'xvii' CHECK (season IN ('xvii', 'xx'));
DROP INDEX one_pending_application;
CREATE UNIQUE INDEX one_pending_application
  ON applications(user_id, season) WHERE status = 'pending';
CREATE INDEX applications_user_season ON applications(user_id, season, created_at DESC);
