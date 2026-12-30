-- Indexes for the reads that scanned a whole table once many academies share it. No data or behaviour changes.
--   attendance_records(player_id, status): a player's own attendance (player and guardian portals, player pages).
--   attendance_sessions(group_id, session_date): the coming sessions of a player's groups (portals, group calendar).
--   attendance_sessions(session_date): today and the last week across academies (platform dashboard).
-- The single-column index on group_id is covered by the new one.
CREATE INDEX IF NOT EXISTS "attendance_records_player_id_status_idx"
  ON "attendance_records" ("player_id", "status");
CREATE INDEX IF NOT EXISTS "attendance_sessions_group_id_session_date_idx"
  ON "attendance_sessions" ("group_id", "session_date");
CREATE INDEX IF NOT EXISTS "attendance_sessions_session_date_idx"
  ON "attendance_sessions" ("session_date");
DROP INDEX IF EXISTS "attendance_sessions_group_id_idx";
