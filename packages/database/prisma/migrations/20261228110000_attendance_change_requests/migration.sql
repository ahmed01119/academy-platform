-- Owner decisions 2026-12-28: once a session is closed (finishing quick attendance closes it), the owner, the admins
-- and the coaches given the permission change it directly (through the correction history); any other coach sends a
-- request with a reason, which an admin or the owner approves or rejects; only an approved request changes the record.
--
-- Additive: one column (off by default), one enum and one table. Nothing existing changes.

ALTER TABLE "tenant_memberships" ADD COLUMN IF NOT EXISTS "can_correct_attendance" BOOLEAN NOT NULL DEFAULT false;

CREATE TYPE "AttendanceChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE "attendance_change_requests" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "session_id" UUID NOT NULL,
  "player_id" UUID NOT NULL,
  "requested_status" "AttendanceStatus" NOT NULL,
  "reason" TEXT NOT NULL,
  "status" "AttendanceChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
  "requested_by_user_id" UUID,
  "decided_by_user_id" UUID,
  "decided_at" TIMESTAMPTZ(3),
  "decision_note" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "attendance_change_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_change_requests_tenant_id_id_key" UNIQUE ("tenant_id", "id"),
  CONSTRAINT "attendance_change_requests_tenant_id_session_id_fkey" FOREIGN KEY ("tenant_id", "session_id")
    REFERENCES "attendance_sessions"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "attendance_change_requests_tenant_id_player_id_fkey" FOREIGN KEY ("tenant_id", "player_id")
    REFERENCES "players"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "attendance_change_requests_requested_by_user_id_fkey" FOREIGN KEY ("requested_by_user_id")
    REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "attendance_change_requests_decided_by_user_id_fkey" FOREIGN KEY ("decided_by_user_id")
    REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "attendance_change_requests_status_not_unmarked" CHECK ("requested_status" <> 'UNMARKED'),
  CONSTRAINT "attendance_change_requests_reason" CHECK (length(trim("reason")) >= 3)
);

CREATE INDEX "attendance_change_requests_tenant_id_status_idx" ON "attendance_change_requests"("tenant_id", "status");
CREATE INDEX "attendance_change_requests_session_id_idx" ON "attendance_change_requests"("session_id");
-- One open request per player per session.
CREATE UNIQUE INDEX "attendance_change_requests_one_pending"
  ON "attendance_change_requests"("session_id", "player_id") WHERE "status" = 'PENDING';

ALTER TABLE "attendance_change_requests" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "attendance_change_requests" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_attendance_change_requests ON "attendance_change_requests"
  FOR ALL
  USING ("tenant_id" = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['academy_runtime', 'academy_runtime_ci', 'sportexus_app', 'academy_app_user'] LOOP
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.attendance_change_requests TO %I', r);
    EXECUTE format('REVOKE DELETE, TRUNCATE ON TABLE public.attendance_change_requests FROM %I', r);
  END LOOP;
END
$$;

-- Rollback (forward migration): DROP TABLE public.attendance_change_requests; DROP TYPE "AttendanceChangeRequestStatus";
