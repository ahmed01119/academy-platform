-- Owner decisions 2026-12-29:
--  1. One quick attendance is ONE session for the academy, with the players split into sections by group. Each group
--     keeps its own row (branch, permissions, reports, evaluations and portals depend on it); the rows of one session
--     share "sheet_id". Existing sessions each get a sheet of their own, so nothing already recorded is regrouped.
--  2. The reason for changing attendance is optional.
--
-- Additive: one column with a default, one index, two columns made nullable, one check removed. No row is deleted.

ALTER TABLE "attendance_sessions" ADD COLUMN "sheet_id" UUID NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX "attendance_sessions_tenant_id_sheet_id_idx" ON "attendance_sessions"("tenant_id", "sheet_id");

ALTER TABLE "attendance_corrections" ALTER COLUMN "reason" DROP NOT NULL;
ALTER TABLE "attendance_change_requests" DROP CONSTRAINT "attendance_change_requests_reason";
ALTER TABLE "attendance_change_requests" ALTER COLUMN "reason" DROP NOT NULL;
