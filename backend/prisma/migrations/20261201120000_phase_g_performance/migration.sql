-- Phase G: Performance Management (PRD-next-phases.md §Phase G)
-- DO NOT RUN against a live/prod database until the GG gate is signed by Talha.
-- Adds goals/OKRs, review cycles, evaluations and 360 feedback, plus the four
-- performance NotificationType values used by the cycle stage-change
-- notifications. All new tables are workspace-scoped; visibility is enforced
-- in PerformanceService (employees only ever see their own rows, and
-- manager/final fields are only released after the cycle is RELEASED).

-- CreateEnum
CREATE TYPE "PerformanceCycleStatus" AS ENUM ('DRAFT', 'SELF_REVIEW', 'MANAGER_REVIEW', 'CALIBRATION', 'RELEASED', 'CLOSED');

-- CreateEnum
CREATE TYPE "PerformanceGoalLevel" AS ENUM ('COMPANY', 'TEAM', 'INDIVIDUAL');

-- CreateEnum
CREATE TYPE "PerformanceGoalStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PerformanceFeedbackStatus" AS ENUM ('REQUESTED', 'SUBMITTED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PERFORMANCE_CYCLE_OPENED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PERFORMANCE_MANAGER_REVIEW_DUE';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PERFORMANCE_RESULTS_RELEASED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'PERFORMANCE_FEEDBACK_REQUESTED';

-- CreateTable
CREATE TABLE "PerformanceCycle" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "status" "PerformanceCycleStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "releasedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceGoal" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "cycleId" TEXT,
    "level" "PerformanceGoalLevel" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "target" TEXT,
    "targetValue" DOUBLE PRECISION,
    "currentValue" DOUBLE PRECISION,
    "unit" TEXT,
    "weight" INTEGER NOT NULL DEFAULT 100,
    "period" TEXT NOT NULL,
    "status" "PerformanceGoalStatus" NOT NULL DEFAULT 'ACTIVE',
    "ownerUserId" TEXT,
    "branchId" TEXT,
    "department" TEXT,
    "parentId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceEvaluation" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "selfRating" INTEGER,
    "selfComments" TEXT,
    "selfSubmittedAt" TIMESTAMP(3),
    "managerId" TEXT,
    "managerRating" INTEGER,
    "managerComments" TEXT,
    "managerSubmittedAt" TIMESTAMP(3),
    "finalRating" INTEGER,
    "finalComments" TEXT,
    "calibratedById" TEXT,
    "calibratedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PerformanceFeedback" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "subjectUserId" TEXT NOT NULL,
    "reviewerUserId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "status" "PerformanceFeedbackStatus" NOT NULL DEFAULT 'REQUESTED',
    "rating" INTEGER,
    "comments" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PerformanceFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PerformanceCycle_workspaceId_status_idx" ON "PerformanceCycle"("workspaceId", "status");

-- CreateIndex
CREATE INDEX "PerformanceGoal_workspaceId_level_idx" ON "PerformanceGoal"("workspaceId", "level");

-- CreateIndex
CREATE INDEX "PerformanceGoal_workspaceId_ownerUserId_idx" ON "PerformanceGoal"("workspaceId", "ownerUserId");

-- CreateIndex
CREATE INDEX "PerformanceGoal_workspaceId_cycleId_idx" ON "PerformanceGoal"("workspaceId", "cycleId");

-- CreateIndex
CREATE INDEX "PerformanceGoal_parentId_idx" ON "PerformanceGoal"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "PerformanceEvaluation_cycleId_userId_key" ON "PerformanceEvaluation"("cycleId", "userId");

-- CreateIndex
CREATE INDEX "PerformanceEvaluation_workspaceId_cycleId_idx" ON "PerformanceEvaluation"("workspaceId", "cycleId");

-- CreateIndex
CREATE INDEX "PerformanceEvaluation_workspaceId_userId_idx" ON "PerformanceEvaluation"("workspaceId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "PerformanceFeedback_cycleId_subjectUserId_reviewerUserId_key" ON "PerformanceFeedback"("cycleId", "subjectUserId", "reviewerUserId");

-- CreateIndex
CREATE INDEX "PerformanceFeedback_workspaceId_cycleId_idx" ON "PerformanceFeedback"("workspaceId", "cycleId");

-- CreateIndex
CREATE INDEX "PerformanceFeedback_workspaceId_reviewerUserId_idx" ON "PerformanceFeedback"("workspaceId", "reviewerUserId");

-- CreateIndex
CREATE INDEX "PerformanceFeedback_workspaceId_subjectUserId_idx" ON "PerformanceFeedback"("workspaceId", "subjectUserId");

-- AddForeignKey
ALTER TABLE "PerformanceCycle" ADD CONSTRAINT "PerformanceCycle_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceCycle" ADD CONSTRAINT "PerformanceCycle_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "PerformanceCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "PerformanceGoal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceGoal" ADD CONSTRAINT "PerformanceGoal_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceEvaluation" ADD CONSTRAINT "PerformanceEvaluation_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceEvaluation" ADD CONSTRAINT "PerformanceEvaluation_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "PerformanceCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceEvaluation" ADD CONSTRAINT "PerformanceEvaluation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceEvaluation" ADD CONSTRAINT "PerformanceEvaluation_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceEvaluation" ADD CONSTRAINT "PerformanceEvaluation_calibratedById_fkey" FOREIGN KEY ("calibratedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceFeedback" ADD CONSTRAINT "PerformanceFeedback_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceFeedback" ADD CONSTRAINT "PerformanceFeedback_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "PerformanceCycle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceFeedback" ADD CONSTRAINT "PerformanceFeedback_subjectUserId_fkey" FOREIGN KEY ("subjectUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceFeedback" ADD CONSTRAINT "PerformanceFeedback_reviewerUserId_fkey" FOREIGN KEY ("reviewerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PerformanceFeedback" ADD CONSTRAINT "PerformanceFeedback_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
