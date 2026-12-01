-- Phase A: Tenant isolation (RC-1..RC-4, F-01..F-11) + user-data performance indexes
-- DO NOT RUN against a live/prod DB without Talha's gate sign-off.
-- NOTE: before applying, backfill workspaceId on existing rows per owning
-- workspace via Membership. Rows with workspaceId = NULL stay invisible to
-- the new workspace-scoped admin queries, and PayrollRun's new unique
-- constraint treats NULL workspaceId rows as distinct in Postgres.

-- AlterTable: new per-tenant config models gain workspaceId
ALTER TABLE "CompanyHoliday" ADD COLUMN "workspaceId" TEXT;
ALTER TABLE "ReimbursementPolicy" ADD COLUMN "workspaceId" TEXT;
ALTER TABLE "IntegrationConfig" ADD COLUMN "workspaceId" TEXT;

-- DropIndex / DropConstraint: global uniques become per-workspace uniques
DROP INDEX "Branch_name_key";
DROP INDEX "Branch_code_key";
DROP INDEX "PayrollRun_period_key";
DROP INDEX "CompanyHoliday_dateIso_key";
DROP INDEX "IntegrationConfig_provider_key";
DROP INDEX "ReimbursementPolicy_category_key";

-- CreateIndex: per-workspace uniques
CREATE UNIQUE INDEX "Branch_workspaceId_name_key" ON "Branch"("workspaceId", "name");
CREATE UNIQUE INDEX "Branch_workspaceId_code_key" ON "Branch"("workspaceId", "code");
CREATE UNIQUE INDEX "PayrollRun_workspaceId_period_key" ON "PayrollRun"("workspaceId", "period");
CREATE UNIQUE INDEX "CompanyHoliday_workspaceId_dateIso_key" ON "CompanyHoliday"("workspaceId", "dateIso");
CREATE UNIQUE INDEX "IntegrationConfig_workspaceId_provider_key" ON "IntegrationConfig"("workspaceId", "provider");
CREATE UNIQUE INDEX "ReimbursementPolicy_workspaceId_category_key" ON "ReimbursementPolicy"("workspaceId", "category");

-- CreateIndex: workspace-scoping / isolation query patterns
CREATE INDEX "Branch_workspaceId_isActive_idx" ON "Branch"("workspaceId", "isActive");
CREATE INDEX "AttendanceRecord_workspaceId_dateIso_idx" ON "AttendanceRecord"("workspaceId", "dateIso");
CREATE INDEX "AttendanceRecord_userId_timestamp_idx" ON "AttendanceRecord"("userId", "timestamp");
CREATE INDEX "AttendanceDay_workspaceId_status_idx" ON "AttendanceDay"("workspaceId", "status");
CREATE INDEX "AttendanceException_status_createdAt_idx" ON "AttendanceException"("status", "createdAt");
CREATE INDEX "LeaveRequest_workspaceId_status_idx" ON "LeaveRequest"("workspaceId", "status");
CREATE INDEX "LeaveRequest_userId_createdAt_idx" ON "LeaveRequest"("userId", "createdAt");
CREATE INDEX "AuditLog_workspaceId_createdAt_idx" ON "AuditLog"("workspaceId", "createdAt");
CREATE INDEX "PayrollRun_workspaceId_status_idx" ON "PayrollRun"("workspaceId", "status");
CREATE INDEX "ReimbursementClaim_workspaceId_status_idx" ON "ReimbursementClaim"("workspaceId", "status");
CREATE INDEX "ReimbursementClaim_workspaceId_period_idx" ON "ReimbursementClaim"("workspaceId", "period");
CREATE INDEX "EmployeeDocument_workspaceId_status_idx" ON "EmployeeDocument"("workspaceId", "status");
CREATE INDEX "EmployeeDocument_workspaceId_expiryDateIso_idx" ON "EmployeeDocument"("workspaceId", "expiryDateIso");
CREATE INDEX "IntegrationConfig_workspaceId_idx" ON "IntegrationConfig"("workspaceId");
CREATE INDEX "ReimbursementPolicy_workspaceId_idx" ON "ReimbursementPolicy"("workspaceId");

-- CreateIndex: general user-data performance (admin lists, directory, team queries)
CREATE INDEX "User_reportsToId_idx" ON "User"("reportsToId");
CREATE INDEX "User_department_idx" ON "User"("department");
CREATE INDEX "User_isActive_department_idx" ON "User"("isActive", "department");
CREATE INDEX "User_isActive_branchId_idx" ON "User"("isActive", "branchId");

-- AddForeignKey
ALTER TABLE "CompanyHoliday" ADD CONSTRAINT "CompanyHoliday_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReimbursementPolicy" ADD CONSTRAINT "ReimbursementPolicy_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "IntegrationConfig" ADD CONSTRAINT "IntegrationConfig_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
