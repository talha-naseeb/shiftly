# Phase C — Approval Record: Async Platform (Queue, Notifications, Integrations)

- **Approver**: Talha
- **Date/time**: drafted by the agent on 2026-11-30 — **Decision: PENDING**
- **Phase**: C — async platform: durable outbox queue, notification/Teams/Outlook/email/push workers, automated document-expiry alerts, admin failed-jobs view
- **Commit**: **PENDING — record the SHA at commit time.** The pre-existing Phase C core was committed with the Phase A/B work; this session's changes are in the working tree, uncommitted. Any SHA written here before the commit exists would be wrong.
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: —
- **Automated evidence**: **AWAITING TALHA'S RUN** — `npm run verify:all` has not been executed against this session's changes (the agent's Mac link is files-only). Agent-side verification is limited to: full code audit of the pre-existing queue components, esbuild syntax checks on all new/edited files, and read-back/diff verification of every file written to the Mac. The new unit specs (queue, worker, expiry alerts) are written but **not executed**.
- **Manual checklist**: rows below (PRD-next-phases.md §Phase C)
- **Open defects**: BullMQ/Redis not adopted (deliberate deviation, see below); admin outbox list not workspace-scoped (carried from Phase A); WPS export stays synchronous (deliberate)
- **Decision**: PENDING
- **Conditions / notes**: Nothing here is deployed; the production database is untouched. **No schema change and no new npm dependencies in this phase**, so there is no migration to deploy and nothing to install before the verify run.

## What Phase C consists of

**Pre-existing core (built 2026-11-29, audited in full for this gate):** `OutboxQueueService` over `IntegrationOutboxEvent` — unique idempotency key per outbound event, compare-and-swap claiming, exponential backoff (6h cap), dead-letter to `DEAD` past `maxAttempts`, stale-lock release for rows abandoned by a dead worker; `OutboxWorkerService` poller gated by `queue.workerEnabled`; provider handlers registered per module — TEAMS/OUTLOOK/EMAIL (`IntegrationsOutboxHandler`; EMAIL throws with no transport configured rather than fake-delivering) and PUSH (`PushOutboxHandler` → Expo Push API against `DeviceToken`s, dead tokens deleted on `DeviceNotRegistered`); producers already migrated (leave Teams card + Outlook OOO, notification pushes incl. bulk, missing-attendance reminders, HR document requests, employee welcome/reset emails); admin outbox list + retry endpoints.

**Added for this gate:** automated document-expiry alerts (`DocumentExpiryAlertsService` — daily scan, windows 60/30/7/1/0 days + weekly once expired, deduplicated per document per expiry date via `Notification.dataJson`, no schema change); `GET /integrations/admin/outbox/stats` (queue counts incl. DEAD); unit specs for the queue service, the worker, and the expiry-alert service. Full detail: `docs/qa/phase-c-report.md`.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| Q-01 | AWAITING VERIFY | Queue idempotency: duplicate `enqueue` of a delivered key sends nothing twice; lost unique-key race treated as success — `outbox-queue.service.spec.ts` (written, not yet run) |
| Q-02 | AWAITING VERIFY | Claiming is compare-and-swap: a second worker claiming a held row gets null — `outbox-queue.service.spec.ts` |
| Q-03 | AWAITING VERIFY | Handler failure backs off (FAILED + future `runAt`); at the attempt budget the row dead-letters (DEAD) — `outbox-queue.service.spec.ts`, `outbox-worker.service.spec.ts` |
| Q-04 | AWAITING VERIFY | Worker killed mid-job: stale RUNNING rows are released before the next claim pass (`releaseStaleLocks`) — `outbox-worker.service.spec.ts` |
| Q-05 | AWAITING VERIFY | A row with no registered handler fails through the retry path instead of being dropped — `outbox-worker.service.spec.ts` |
| Q-06 | AWAITING VERIFY | Expiry alerts fire once per window per expiry date; re-running the scan sends no duplicate; renewal re-arms — `document-expiry-alerts.service.spec.ts` |
| Q-07 | AWAITING VERIFY | Full regression: `npm run verify:all` exit 0 with this phase's changes in the tree |
| Q-08 | NOT RUN | Kill a worker mid-job against a live DB and confirm resume with no duplicate sends (Talha, local/staging) |
| Q-09 | NOT RUN | Browser-agent E2E: leave approval triggers manager + HR notifications visible in the panel and recorded in the DB (Talha, browser) |
| Q-10 | NOT RUN | Soak: 500 queued events processed with zero loss in staging (PRD testing item; no staging environment exists yet) |
| Q-11 | NOT RUN | WPS export downloads a correct file end to end (generation is synchronous by design — see report; browser check still applies) |

## Deferred / deviated from the PRD scope (marked deliberately)

- **BullMQ + Redis**: not adopted. The durable Postgres outbox meets every functional requirement in the PRD's Phase C scope (no lost events, retry + dead-letter, idempotency, resume after worker death), Redis is absent from the local verify environment, and the app must stay green without it. Redis enters the stack in Phase E (throttling/session limits per the PRD); BullMQ can then be layered behind the existing `OutboxQueueService` API without touching producers.
- **WPS/payroll exports on workers**: not moved. WPS generation is a pure DB aggregation persisted in-request (`PayrollWpsExport`); there is no external side effect to protect. Moving it needs a file-storage/download design that does not exist yet.
- **Outbox workspace scoping**: `IntegrationOutboxEvent` still has no `workspaceId` column (Phase A partial). The admin list exposes other workspaces' outbox metadata to an HR_ADMIN. Proper fix is a follow-up migration (add column, backfill from payloads, scope queries) — recommended before onboarding a second real client.

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature:
- Date:

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
