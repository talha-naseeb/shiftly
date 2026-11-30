-- Phase D: workspace attribution for the integration outbox (Phase A/C carry-over).
-- DO NOT RUN against a live/prod DB without Talha's gate sign-off.
-- Adds IntegrationOutboxEvent.workspaceId so the admin outbox list/stats can be
-- scoped to the caller's workspace. Rows whose payload carries no workspaceId
-- keep NULL and stay visible to the platform operator only (the Phase A rule:
-- unattributed rows are invisible to workspace-scoped admin queries).

-- AlterTable: tenant attribution column
ALTER TABLE "IntegrationOutboxEvent" ADD COLUMN "workspaceId" TEXT;

-- Backfill: TEAMS / OUTLOOK rows (and any producer that already stamps the
-- payload) carry workspaceId inside payloadJson. Only adopt values that point
-- at a real workspace, so the foreign key below can never fail on junk data.
UPDATE "IntegrationOutboxEvent" AS e
SET "workspaceId" = e."payloadJson" ->> 'workspaceId'
WHERE e."workspaceId" IS NULL
  AND e."payloadJson" ->> 'workspaceId' IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "Workspace" AS w WHERE w."id" = e."payloadJson" ->> 'workspaceId'
  );

-- Keep the column populated for every future row without touching the queue
-- producers: whenever a payload carries a valid workspaceId and the column is
-- still empty, copy it across on insert/update.
CREATE OR REPLACE FUNCTION "integration_outbox_event_set_workspace_id"()
RETURNS trigger AS $$
BEGIN
  IF NEW."workspaceId" IS NULL AND NEW."payloadJson" ->> 'workspaceId' IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM "Workspace" AS w WHERE w."id" = NEW."payloadJson" ->> 'workspaceId') THEN
      NEW."workspaceId" := NEW."payloadJson" ->> 'workspaceId';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "IntegrationOutboxEvent_workspace_from_payload" ON "IntegrationOutboxEvent";
CREATE TRIGGER "IntegrationOutboxEvent_workspace_from_payload"
  BEFORE INSERT OR UPDATE OF "payloadJson", "workspaceId" ON "IntegrationOutboxEvent"
  FOR EACH ROW
  EXECUTE FUNCTION "integration_outbox_event_set_workspace_id"();

-- CreateIndex: workspace-scoped admin list/stats query pattern
CREATE INDEX "IntegrationOutboxEvent_workspaceId_status_idx" ON "IntegrationOutboxEvent"("workspaceId", "status");

-- AddForeignKey
ALTER TABLE "IntegrationOutboxEvent" ADD CONSTRAINT "IntegrationOutboxEvent_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE SET NULL ON UPDATE CASCADE;
