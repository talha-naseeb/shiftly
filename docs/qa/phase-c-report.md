# Phase C — Async Platform (Queue, Notifications, Integrations): Report

- **Date**: 2026-11-30
- **Branch**: `development` (working tree, **nothing committed** — left for Talha's commit, per instructions)
- **PRD scope**: PRD-next-phases.md §Phase C — BullMQ + Redis queue; notification dispatch, Teams/Outlook delivery, WPS/payroll exports and document-expiry alerts on workers with retry + dead-letter; real push to DeviceTokens; idempotency keys on all outbound events; admin view of failed jobs.

## Headline finding: most of Phase C already existed

A careful audit (every file read, not assumed) found that the core of Phase C was already built on 2026-11-29, apparently in an earlier session whose work this report now documents and completes. The durable-queue infrastructure, both delivery handlers, the producer migrations and the admin outbox view were all present and consistent with the Phase A patterns. This session implemented only the genuinely missing parts (listed separately below) and did **not** rewrite working, previously-verified code.

## Already implemented before this session (verified by code read)

| Piece | Where | Notes |
|---|---|---|
| Durable outbox queue | `backend/src/modules/queue/outbox-queue.service.ts` | `enqueue`/`enqueueMany` keyed by a unique `idempotencyKey` (duplicate key = success, delivered rows returned unchanged unless `requeueDelivered`); compare-and-swap claiming (`PENDING`/`FAILED` → `RUNNING`, attempt counter incremented atomically); exponential backoff capped at 6h; **dead-letter**: row goes `DEAD` past `maxAttempts`; `releaseStaleLocks` frees rows abandoned by a dead worker (this is the "kill a worker mid-job, jobs resume" mechanism); `stats`, `list`, `requeue` for operators |
| Worker | `backend/src/modules/queue/outbox-worker.service.ts` | In-process poller (`QUEUE_POLL_INTERVAL_MS`, default 5s), gated by `queue.workerEnabled` (off under `NODE_ENV=test`); `drainOnce()` / `deliverNow()` callable directly so tests and request handlers never wait on a timer |
| Handler registry | `backend/src/modules/queue/outbox-handler.ts` | Providers register themselves from their own modules, avoiding import cycles |
| Teams / Outlook / Email delivery | `IntegrationsOutboxHandler` in `integrations.service.ts` | TEAMS adaptive cards + OUTLOOK out-of-office sync enqueue with stable keys (`TEAMS:LEAVE_CARD:<leaveId>`, `OUTLOOK:LEAVE_OOO:<leaveId>`); EMAIL delivers through the `EMAIL_WEBHOOK_URL` transport and **throws when no transport is configured**, so the row backs off and dead-letters instead of being marked sent — no fake delivery |
| Push delivery | `PushOutboxHandler` in `notifications.service.ts` | Real delivery to `DeviceToken`s via the Expo Push API (which fronts FCM/APNs for this Expo app); `DeviceNotRegistered` receipts delete the dead token; a user with no device is a successful no-op. The in-app `Notification` row is created first and stays the source of truth |
| Producers migrated off the request path | leaves (Teams card, Outlook OOO), notifications (`createNotification`/`createNotifications` enqueue one push per recipient, no network in-request), missing-attendance reminders (bulk), HR document requests (push + email), employees (welcome / password-reset emails via `queue.enqueue`) | All carry idempotency keys |
| Admin view of failed jobs | `GET /integrations/admin/outbox` (filter by provider/status/resourceId), `POST /integrations/admin/outbox/:id/retry`, `POST /integrations/admin/retry-all` | HR_ADMIN / SUPER_ADMIN only (RolesGuard) |
| Config | `queue` block in `src/config/configuration.ts` | `QUEUE_WORKER_ENABLED`, `QUEUE_POLL_INTERVAL_MS`, `QUEUE_BATCH_SIZE`, `QUEUE_MAX_ATTEMPTS`, `QUEUE_BACKOFF_BASE_MS`, `QUEUE_STALE_LOCK_MS` |
| Document-expiry reminders (manual) | `POST /documents/reminders/expiring` → `DocumentsService.sendExpiryReminders` | Existed, but HR-triggered only and with no dedup memory — see below |

## Implemented in this session

1. **Automated document-expiry alerts** — `backend/src/modules/documents/document-expiry-alerts.service.ts` (new), registered in `DocumentsModule`.
   The PRD lists document-expiry alerts as worker scope; until now nothing ran them automatically, and the manual endpoint created a fresh notification + push on every trigger. The new `DocumentExpiryAlertsService` runs a daily scan (5-minute initial delay, then every 24h; same `queue.workerEnabled` gate as the outbox worker, so it is off in tests) over every document with an `expiryDateIso`, and alerts the owner at fixed windows — 60 / 30 / 7 / 1 / 0 days before expiry, then weekly once expired. Dedup needs **no schema change**: each alert's `Notification.dataJson` carries `{ documentId, expiryDateIso, expiryAlertWindow }` and the scan skips a document whose exact triple already exists, so one alert per window per expiry date; renewing a document (new expiry date) re-arms all windows. The alert is a normal notification, so its push rides the existing outbox queue with retry/dead-letter. The scan is platform-wide (like the outbox itself) but an alert only ever goes to the document's own owner about their own document — no tenant data crosses workspaces.
2. **Queue stats endpoint** — `GET /integrations/admin/outbox/stats` (new route in `integrations.controller.ts`, delegating to `OutboxQueueService.stats()` via `IntegrationsService.getOutboxStats()`). Returns counts by status — pending / running / delivered / failed / **dead** — completing the admin failed-jobs view (the list endpoint already existed; the counts did not).
3. **Unit tests for the queue code** (none existed):
   - `backend/src/modules/queue/outbox-queue.service.spec.ts` — enqueue idempotency (new key, already-delivered, requeue-delivered, lost unique-key race), CAS claim win/lose, failure backoff vs dead-letter at the attempt budget, stale-lock release, backoff curve + 6h cap, bulk enqueue.
   - `backend/src/modules/queue/outbox-worker.service.spec.ts` — disabled-worker gate, drain delivers via handler, handler throw → failure path, no-handler row fails instead of dropping, stale locks released before claiming, `deliverNow` claim-lost and inline-delivery paths.
   - `backend/src/modules/documents/document-expiry-alerts.service.spec.ts` — window mapping, alert at D30, duplicate skip on re-run, re-arm after renewal, non-window day ignored, D0 + weekly-expired behaviour, disabled gate.

## Files changed (complete list)

**New (4):**
- `backend/src/modules/documents/document-expiry-alerts.service.ts`
- `backend/src/modules/documents/document-expiry-alerts.service.spec.ts`
- `backend/src/modules/queue/outbox-queue.service.spec.ts`
- `backend/src/modules/queue/outbox-worker.service.spec.ts`

**Edited (3):**
- `backend/src/modules/documents/documents.module.ts` — register `DocumentExpiryAlertsService` as a provider
- `backend/src/modules/integrations/integrations.service.ts` — add `getOutboxStats()`
- `backend/src/modules/integrations/integrations.controller.ts` — add `GET admin/outbox/stats` route (same RolesGuard pattern)

**Docs (2):**
- `Mac-HR/docs/qa/phase-c-report.md` (copy of this report)
- `Mac-HR/docs/qa/gates/phase-c.md` (draft gate, Decision: PENDING)

**No schema change, therefore no migration.** Nothing in this session's work needs a new column or table (alert dedup reuses `Notification.dataJson`; the stats endpoint reads the existing outbox table). `prisma migrate deploy` is **not** required for Phase C.

**No new npm dependencies.** Nothing to `npm install`.

## Deliberate partials / deviations (marked honestly, as in previous phase reports)

1. **BullMQ + Redis were NOT adopted, although the PRD names them.** The PRD's functional requirements — nothing user-facing blocks on or is lost with a request, retry + dead-letter, idempotency, resume after a killed worker — are all already met by the durable Postgres outbox above, which is also the pattern the codebase had already committed to (the `IntegrationOutboxEvent` table predates Phase C). Swapping the transport for BullMQ would have replaced a verified mechanism with an unverifiable one: Redis is not present in Talha's local verify environment, and the standing constraint is that the app must boot and pass `verify:all` with no Redis running. Redis does enter this stack in **Phase E** (PRD: throttling/session rate limits move to Redis); BullMQ can then be added as a wake-up transport behind the same `OutboxQueueService` API without touching any producer. Recorded here as a deviation for the gate, not hidden.
2. **WPS / payroll exports were NOT moved to a worker.** `PayrollService.generateMudadWpsFile` is a pure database aggregation whose output is persisted as a `PayrollWpsExport` row inside the request — there is no external side effect to lose and nothing to retry. Moving it behind the queue would require a file-storage + download redesign that does not exist yet, for no reliability gain. It stays synchronous deliberately; the PRD's export-correctness test item is unaffected.
3. **The admin outbox list is still not workspace-scoped** (carried over from the Phase A audit, unchanged). `IntegrationOutboxEvent` has no `workspaceId` column; the payload carries it only for TEAMS/OUTLOOK rows. An HR_ADMIN can therefore list other workspaces' outbox *metadata* (event types, resource ids, error strings — no document or salary content) via `/integrations/admin/outbox`. The proper fix is a schema change (add `workspaceId`, backfill from payloads, scope the queries) and was not half-done here; recommended as a small follow-up migration before onboarding a second real client.
4. **Direct FCM/APNs is not implemented** — push goes through the Expo Push Service, which is the correct transport for this Expo app (it fronts FCM/APNs itself).
5. **PRD Phase C testing items NOT run**: kill-a-worker-mid-job and the 500-event soak are staging exercises; the browser-agent E2E (leave approval → manager + HR notifications in panel and DB) needs the running app. The mechanisms they exercise (stale-lock release, idempotent enqueue) are unit-tested in this session's specs, but the end-to-end runs themselves are recorded as NOT RUN in the draft gate.

## Verification

**Verified in this session:**
- Every pre-existing Phase C component listed above was read in full from the Mac (queue service, worker, handler registry, integrations service, notifications service, documents service, configuration, schema) — the audit claims are from the code, not from filenames.
- All 4 new files and both edited integrations files pass an esbuild transpile/syntax check (project-style tsconfig with `experimentalDecorators` for the controller).
- Uploaded files were read back / re-uploaded and diffed: the new service and specs on the Mac are byte-identical to the syntax-checked copies; edited regions were read back from the Mac and match the intended change exactly.

**NOT verified (needs Talha's run — the Mac link is files-only):**
- TypeScript typecheck, Jest runs, and the full `npm run verify:all`. The new specs are written against mocked Prisma in the repo's existing spec style, but they have not been executed.
- App boot with `DocumentExpiryAlertsService` registered (Nest DI resolution) — only exercised by the verify run / a local start.

## Commands for Talha

No installs, no migrations. From the Mac-HR root:

```
npm run verify:all
```

Targeted first pass (faster signal on just this phase's tests), from `backend/`:

```
npx jest src/modules/queue src/modules/documents --runInBand
```

See `Mac-HR/PHASE-C-COMMANDS.txt` for the same commands in copy-paste form.

## Recommended next steps

1. Run verify:all; if green, sign the draft gate `docs/qa/gates/phase-c.md` (record the commit SHA at commit time — the gate is invalid for any other SHA).
2. Small follow-up migration (own gate): add `workspaceId` to `IntegrationOutboxEvent`, backfill from payloads, and scope `/integrations/admin/outbox` — closes partial #3 before a second real client onboards.
3. Phase D (Surfaces 2+1) is next per the PRD; Redis/BullMQ re-evaluation belongs to Phase E.
