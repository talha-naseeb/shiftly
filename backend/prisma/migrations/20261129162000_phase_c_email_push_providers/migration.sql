-- Phase C: EMAIL and PUSH become first-class outbound providers so the queue can
-- retry them. (ALTER TYPE ADD VALUE cannot run in the same transaction as a
-- statement that consumes the new value, so it gets its own migration file.)
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'EMAIL';
ALTER TYPE "IntegrationProvider" ADD VALUE IF NOT EXISTS 'PUSH';
