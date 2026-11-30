-- Phase C: durable outbox queue with retry backoff, claim locking and a dead-letter state.
ALTER TYPE "IntegrationEventStatus" ADD VALUE IF NOT EXISTS 'RUNNING';
ALTER TYPE "IntegrationEventStatus" ADD VALUE IF NOT EXISTS 'DEAD';

ALTER TABLE "IntegrationOutboxEvent"
  ADD COLUMN "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "lockedAt" TIMESTAMP(3),
  ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 5;

CREATE INDEX "IntegrationOutboxEvent_status_runAt_idx" ON "IntegrationOutboxEvent" ("status", "runAt");
