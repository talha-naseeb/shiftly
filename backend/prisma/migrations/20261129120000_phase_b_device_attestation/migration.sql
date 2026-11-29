-- Phase B: attendance device attestation (PRD-next-phases.md line 50)
-- DO NOT RUN against a live/prod database until the GB gate is signed by Talha.
-- Adds the enrolled-device registry, the server-derived punch verdict, and the
-- replay guard on client event ids. Existing rows keep their recorded status and
-- become UNATTESTED, which the admin surfaces as "needs review".

-- CreateEnum
CREATE TYPE "AttestationStatus" AS ENUM ('VERIFIED', 'UNATTESTED', 'FAILED', 'REPLAYED');

-- AlterEnum
ALTER TYPE "ExceptionType" ADD VALUE IF NOT EXISTS 'UNATTESTED_PUNCH';
ALTER TYPE "ExceptionType" ADD VALUE IF NOT EXISTS 'ATTESTATION_FAILED';
ALTER TYPE "ExceptionType" ADD VALUE IF NOT EXISTS 'REPLAYED_PUNCH';
ALTER TYPE "ExceptionType" ADD VALUE IF NOT EXISTS 'CLIENT_TRUST_SIGNAL';

-- CreateTable
CREATE TABLE "DeviceRegistration" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT,
    "userId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "platform" "DevicePlatform" NOT NULL,
    "secretHash" TEXT NOT NULL,
    "secretEncrypted" TEXT NOT NULL,
    "enrolledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceRegistration_userId_deviceId_key" ON "DeviceRegistration"("userId", "deviceId");

-- CreateIndex
CREATE INDEX "DeviceRegistration_workspaceId_idx" ON "DeviceRegistration"("workspaceId");

-- CreateIndex
CREATE INDEX "DeviceRegistration_userId_revokedAt_idx" ON "DeviceRegistration"("userId", "revokedAt");

-- AddForeignKey
ALTER TABLE "DeviceRegistration" ADD CONSTRAINT "DeviceRegistration_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceRegistration" ADD CONSTRAINT "DeviceRegistration_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "AttendanceRecord" ADD COLUMN "attestationStatus" "AttestationStatus" NOT NULL DEFAULT 'UNATTESTED';
ALTER TABLE "AttendanceRecord" ADD COLUMN "attestationReason" TEXT;
ALTER TABLE "AttendanceRecord" ADD COLUMN "attestationProvider" TEXT;
ALTER TABLE "AttendanceRecord" ADD COLUMN "deviceRegistrationId" TEXT;

-- CreateIndex
CREATE INDEX "AttendanceRecord_workspaceId_attestationStatus_idx" ON "AttendanceRecord"("workspaceId", "attestationStatus");

-- CreateIndex: replay guard. NULL clientEventId rows stay distinct in Postgres, so
-- legacy punches without an event id are unaffected.
CREATE UNIQUE INDEX "AttendanceRecord_userId_clientEventId_key" ON "AttendanceRecord"("userId", "clientEventId");

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_deviceRegistrationId_fkey" FOREIGN KEY ("deviceRegistrationId") REFERENCES "DeviceRegistration"("id") ON DELETE SET NULL ON UPDATE CASCADE;
