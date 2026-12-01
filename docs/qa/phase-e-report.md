# Phase E — Backend Hardening & Scale: Report

- **Date**: 2026-11-30
- **Branch**: `development` (working tree, **nothing committed** — left for Talha's commit steps in `PHASE-E-COMMANDS.txt`)
- **PRD scope**: PRD-next-phases.md §Phase E — split god services; payroll rules engine (versioned statutory rules, runs pin the rule version, anomaly guard wired to the rules); pagination + range filters on list endpoints; observability (structured logging, health/readiness, Sentry-compatible error tracking, production Swagger opt-in **and** authenticated); Redis throttling with in-process fallback; diagnose the 11 Nov Render deploy failures; Phase D leftovers (Super Admin extraction, platform MFA) only if the rest completes.
- **Access**: Mac files-only link. No shell, git, npm, or migrations were run **on the Mac** by the agent. Every changed/created file was read back or byte-count verified after writing.
- **Verification the agent DID run** (stronger than Phases C/D): the real backend code for the touched modules was executed on the agent's VM in a Jest harness (real jest 29 + ts-jest, real @nestjs/* and @nestjs/throttler 5.2.0 packages, Prisma client stubbed with the schema's exact enum values, Prisma/DI leaf services stubbed). **130 tests across 14 suites passed** against the actual Phase E code (details per workstream). What this does NOT replace: the Mac-side `tsc --noEmit` over the whole backend, `nest build`, the e2e suites, and `verify:all` — those are Talha's run (see Commands). Files that pull the whole module graph (`app.module.ts`, `main.ts`) were esbuild syntax-checked and reviewed line by line, but not compiled in the harness.

## Headline findings from the audit (before building)

- `/health` already existed as a **deep** check (DB `SELECT 1`, 503 when down) — and `render.yaml` used it as the deploy health-check path, so a database blip fails deploys (WS7). Liveness/readiness probes were the gap (WS5).
- Swagger was already off in production unless `SWAGGER_ENABLED=true`, but when opted in it was **unauthenticated** (WS5).
- The throttler used @nestjs/throttler **v5.2.0** with default in-memory storage; its storage contract is `increment(key, ttlMs) → { totalHits, timeToExpireSeconds }` (verified against the installed package, not documentation memory) (WS6).
- `HttpLoggerMiddleware` already assigned request IDs, redacted sensitive query keys, and kept a 200-entry recent-log ring buffer — structured output was the gap, not the middleware (WS5).
- Payroll math already lived in pure utils (`gosi.util.ts`, `statutory.util.ts`), and `PayrollRun.gosiPolicyJson` already existed — rule-version pinning needed **no migration** (WS3).
- Pagination was inconsistent: audit-logs and the admin employee list were properly paginated; notifications used limit/offset; leaves (100/200), attendance (30/50/100), outbox (100) were silently hard-capped; claims, documents, employee directory, workspace members, payroll lists were uncapped (WS4).
- **The next production deploy would crash-loop**: since Phase B, the production configuration refuses to boot without `DEVICE_KEY_ENCRYPTION_SECRET`, and that variable was **not in render.yaml** (WS7).

## Workstream 1 — Payroll golden-file tests (safety net, written FIRST)

**Done.** `backend/src/modules/payroll/payroll-golden.spec.ts` pins current payroll behaviour for a fixed dataset (period `2026-11`, workspace `ws-golden`) before any payroll code was touched:

- 6 GOSI cases (Saudi/non-Saudi, wage-cap boundary at SAR 45,000 contributory wage) and 7 EOSB cases (Art. 84/85 bands, resignation fractions) against the pure calculators.
- A full `preparePayrollRun` over 4 employees covering: above-cap salary, unpaid leave (2 days, Mon–Tue 2026-11-02/03), overtime priced by the Art. 107 formula (hourly = monthly/240 × 1.5), a negative adjustment, an approved claim, and a bonus. Pinned totals (halalas): gross 9,265,000; GOSI employee 633,750 / employer 783,750; net 8,577,916.
- The live `getMyPayslip` preview path, and the exact WPS CSV bytes (sha256-pinned).

Every expected value was produced by **running the real utils/service code**, not hand-computed. The spec was written against the pre-split service and kept green through the WS2 split and WS3 rules wiring — the drift alarm it was built to be.

## Workstream 2 — God-service splits (no behaviour change)

**Done** for all three services, using one pattern: the original class becomes a **thin facade with the identical constructor and public method signatures**, composing focused sub-services internally (`new`), and the sub-services are also registered as module providers. Existing specs construct the facade with mocks, so they pass untouched; controllers needed no changes.

- **Payroll** (1,308 lines) → `payroll-shared.ts` (pure helpers), `payroll-run.service.ts`, `payslip.service.ts`, `payroll-wps.service.ts`, `payroll-eosb.service.ts`, `payroll-anomaly.service.ts`, facade `payroll.service.ts`, updated `payroll.module.ts`.
- **Workspaces** (1,736 lines) → `workspace-members.service.ts`, `workspace-lifecycle.service.ts` (owns `createClientWorkspace` + seat/plan validation), `workspace-invites.service.ts`, `workspace-sso.service.ts`, `platform-workspaces.service.ts`, facade `workspaces.service.ts` (re-exports `WorkspaceSeatSummary`), updated `workspaces.module.ts`.
- **Attendance** (1,118 lines) → `attendance-punch.service.ts` (punch core + offline sync + device attestation verify), `attendance-shifts.service.ts`, `attendance-remote.service.ts`, `attendance-exceptions.service.ts`, `attendance-devices.service.ts`, `attendance-queries.service.ts`, facade `attendance.service.ts`, updated `attendance.module.ts`.

Two real bugs were caught by running the existing suites against the split in the harness (the original god classes pass the same suites — these were split defects, fixed before shipping):

1. `AttendancePunchService` initially missed the `DeviceAttestationService` dependency that `punch()` calls (10 failing tests → fixed by injecting it as the 4th constructor parameter).
2. The offline-sync spec spies on `service.punch`; in the god class the sync replayed through that same method, but in the split it replays through the punch sub-service. Fix: the facade exposes its composed `punchService` as a documented public readonly surface, and the one spy in `attendance.service.spec.ts` was retargeted to `service.punchService` (the only spec change in WS2; the behaviour asserted is identical).

## Workstream 3 — Payroll rules engine

**Done.** `backend/src/modules/payroll/payroll-rules.ts`:

- `PayrollRuleSet` — versioned statutory rules as **versioned config tables in code** (decision, justified in the file header: one statutory country today; rate changes are rare, high-blast-radius events that should go through code review + golden tests + a gate, not a runtime edit; the shape maps 1:1 onto a future DB table if a second country lands). Current set: **`SA-2026.1`** (effective from period `2000-01`, open-ended) — GOSI Saudi employee 9.75% / employer 11.75%, non-Saudi employer 2%, wage cap SAR 45,000; overtime divisor 240 × 1.5; unpaid-leave daily divisor 30; EOSB descriptor (0.5 month/yr first 5 years, 1.0 after; resignation 0 / ⅓ / ⅔ / full at <2 / 2–5 / 5–10 / 10+ years); anomaly net-pay variance threshold 15%.
- `resolvePayrollRuleSet(period)` resolves the set covering a run's period and throws if none does.
- **Wiring**: run preparation resolves the set for the run period and sources every GOSI rate/divisor from it; the run's existing `gosiPolicyJson` snapshot gains `ruleVersion` (**no schema change, no migration**); each payslip's `breakdownJson` gains `ruleVersion` and its recorded `gosiRates`; run responses expose top-level `ruleVersion`.
- **Anomaly guard wired to the rules**: the net-pay variance threshold now comes from the pinned rule set, and a new **GOSI_RATE_MISMATCH (HIGH)** check compares each payslip's recorded rates against the rule set pinned for its run — a run computed under drifted rates is flagged instead of silently trusted.
- `payroll-rules.spec.ts` pins resolution, non-overlap of versions, and drift guards between the rule set and the calculator defaults. Golden tests assert `ruleVersion: 'SA-2026.1'` additively and still pass — current rates produce identical money.

## Workstream 4 — Pagination + range filters

**Done.** New shared convention in `backend/src/common/utils/pagination.util.ts` (+ 9 unit tests): every array-returning list endpoint now accepts `?limit=&offset=&from=&to=`. The change is **strictly additive** — response shapes are unchanged (arrays stay arrays), and with no parameters each endpoint keeps exactly the cap it had (or stays uncapped), so mobile/web-admin consumers see identical first pages. `limit` clamps to [1, 1000]; malformed range dates are a 400 (matching how malformed payroll periods are already rejected).

Endpoints changed (service + controller):

| Endpoint | Before | Now |
|---|---|---|
| `GET /leaves/my-requests` | hard cap 100 | default 100 + limit/offset |
| `GET /leaves/pending` | hard cap 100 (both branches) | default 100 + limit/offset |
| `GET /leaves/admin` | hard cap 200 | default 200 + limit/offset + `from`/`to` on leave startDate |
| `GET /claims/my`, `GET /claims/pending` | uncapped | limit/offset (uncapped default) |
| `GET /claims/admin` | uncapped | limit/offset + `from`/`to` on createdAt |
| `GET /documents/my`, `/documents/user/:id`, `/documents/admin` | uncapped | limit/offset (uncapped default) |
| `GET /attendance/my-history` | limit only | + offset |
| `GET /attendance/all` | limit only (100) | + offset + `from`/`to` on dateIso |
| `GET /employees` (directory) | uncapped | limit/offset (uncapped default — the mobile directory expects the full roster) |
| `GET /payroll/runs`, `GET /payroll/my-payslips` | uncapped | limit/offset (uncapped default; runs are monthly, naturally small) |
| `GET /workspaces/current/members` | uncapped | limit/offset (uncapped default; seat-bounded) |
| `GET /integrations/admin/outbox` | hard cap 100 | default 100 + limit/offset |

Already consistent, left untouched: audit-logs (page/pageSize with capped window), admin employee list (page/pageSize), notifications (limit/offset). Small bounded config-style lists (branches, shifts, claim policies, SSO config) were audited and deliberately left — they are per-workspace configuration, not growing data.

## Workstream 5 — Observability

**Done.**

- **Structured logging**: `HttpLoggerMiddleware` extended, not replaced — entries gain a `level` (info/warn/error from status), and with `LOG_FORMAT=json` each request is written to stdout as one JSON object per line (raw write, so aggregators don't have to unwrap the Nest logger's text format). Default output is the historical human line, byte for byte (pinned by a new spec). Redaction and the ring buffer are unchanged.
- **Health probes**: existing `GET /health` (deep check; unchanged — monitoring and the Phase A-era contract rely on it) plus new `GET /health/live` (process-only liveness) and `GET /health/ready` (readiness: 200 `{status:'ready'}` when the DB answers, 503 otherwise), both `@Public`.
- **Error tracking**: new `ErrorTrackingService` (CommonModule, global) — a Sentry-compatible hook with **no SDK and no account dependency**. No `SENTRY_DSN` → `captureException` is a strict no-op. With a DSN, events are POSTed to the Sentry envelope ingestion endpoint (the official wire format) via built-in fetch, fire-and-forget with a 2s timeout, all failures swallowed. Wired into `HttpExceptionFilter` for 5xx only, with requestId/method/path/status/user context. The filter's tracker parameter is optional and `configure-app.ts` resolves it defensively, so bare constructions in older tests keep working.
- **Swagger**: production policy centralised in `bootstrap/swagger-auth.ts` — docs in production now require `SWAGGER_ENABLED=true` **and** `SWAGGER_USERNAME`/`SWAGGER_PASSWORD`; when enabled they sit behind HTTP Basic auth (timing-safe compare) on `/api/docs`, `/api/docs-json`, `/api/docs-yaml`. Opt-in without credentials fails closed with a bootstrap warning. Non-production behaviour unchanged.
- `configuration.ts` gained `observability` (sentryDsn, logFormat) and `redis` (url) sections; the existing configuration spec still passes.

## Workstream 6 — Redis throttling

**Done.** `backend/src/common/throttler/redis-throttler.storage.ts`:

- Implements the **actual installed** @nestjs/throttler v5.2.0 storage contract (`increment(key, ttlMs) → { totalHits, timeToExpireSeconds }`), verified against the package itself.
- `createThrottlerStorage()` is wired as the `storage` option in `app.module.ts`. **REDIS_URL unset → returns undefined → Nest's default in-process storage** — local dev and the whole verify suite keep working with no Redis, exactly as before.
- REDIS_URL set → sliding-window counters in Redis (sorted set scored by hit time, atomic Lua script — the same semantics as the built-in storage, which decrements each hit after its ttl), shared across instances.
- Redis erroring at request time → per-process in-memory fallback counters + a warning throttled to one per minute. Rate limiting can never 500 a request or take the API down.
- **ioredis is loaded lazily via `require()`** so the package is only needed when REDIS_URL is configured; if it is missing, the factory logs the exact install command and falls back. **New dependency (only when enabling Redis): `npm install ioredis`** — also Step 0 of the commands file. It is NOT installed yet and nothing in the default path needs it.
- Honest limit: the Lua script has never run against a real Redis (none exists in the verify environment or the agent's). Its semantics are unit-tested via a fake client implementing the same window logic, and the fallback path is unit-tested directly; the script itself is verified by inspection only. First real exercise happens when a REDIS_URL (e.g. Upstash) is provisioned.

## Workstream 7 — Render deploy failures (11 Nov 2026): diagnosis

Repo-side diagnosis only — no Render account access. The three failed deploys of 11 Nov predate Phases A–E; the repo state that produced them had these defects, in likelihood order:

1. **`DATABASE_URL` / `DATABASE_URL_UNPOOLED` are `sync: false`** — Render creates them empty until someone pastes values in the dashboard. If they were never pasted, the start command's `npx prisma migrate deploy` fails immediately AND the app config throws on boot (production requires DATABASE_URL). Three identical failures in a row fits an environment that was never completed. **Check the dashboard first.**
2. **Health-check path was the deep DB check** (`/api/health` returns 503 whenever the DB is unreachable). Even a perfectly booted process fails the deploy if the database is briefly unreachable or the URL points at a suspended/wrong Neon branch. **Fixed repo-side**: `healthCheckPath` is now `/api/health/live` (WS5 liveness); `/api/health` and `/api/health/ready` remain for monitoring.
3. **Free-plan build pressure**: `npm install --include=dev && npx prisma generate && npm run build` on the free tier's build resources can OOM/timeout, presenting as flaky build failures unrelated to code. Mitigation is plan-side (or a prebuilt Docker image later); nothing repo-side was provably wrong in the build command itself — `prisma generate` is present and `start:prod` (`node dist/src/main`) matches the actual `dist/` layout.
4. **Unpinned Node version**: no `engines`, no `.nvmrc`, no `NODE_VERSION` — Render chose the runtime, and a default change can break a Prisma/Nest build with zero repo changes. **Fixed repo-side**: `NODE_VERSION=20` in render.yaml + `backend/.nvmrc`.

**A NEW blocker the 11 Nov deploys did not have, fixed in this phase**: since Phase B, production boot throws without `DEVICE_KEY_ENCRYPTION_SECRET`, which render.yaml did not declare — the next deploy would have crash-looped even with a green build. render.yaml now declares it with `generateValue: true`. render.yaml also declares the Phase E optionals (`SENTRY_DSN`, `REDIS_URL`, `SWAGGER_*`) as `sync: false` so they are discoverable in the dashboard and safely absent by default.

**Render dashboard checklist for Talha** (5 minutes, in order):
1. Service `shiftly-backend` → Environment: confirm `DATABASE_URL` and `DATABASE_URL_UNPOOLED` have real values (Neon **production** branch; pooled URL for DATABASE_URL, direct for UNPOOLED). If empty — that was the 11 Nov failure.
2. Confirm `JWT_SECRET` exists (auto-generated) and, after this phase's render.yaml lands, `DEVICE_KEY_ENCRYPTION_SECRET` appears.
3. Open the 11 Nov deploy logs (Events → failed deploys) and match the failure stage: *build* error vs *migrate deploy* error vs *health check* timeout — each points at items 3, 1, 2 above respectively.
4. Check the Neon production branch is not suspended/paused (Neon console) — a paused branch makes `/api/health` 503 and `migrate deploy` hang.
5. Confirm the service region and Neon region roughly match (cross-region latency on a free plan aggravates health-check timeouts).
6. Decide on Redis: leave `REDIS_URL` unset (in-process throttling, fine for one free instance) or add an Upstash URL later — the code handles both.

## Workstream 8 — Phase D leftovers

**Not started — deliberately, per the brief's "never leave them half-done" rule.** Both items are designed below so the next session starts from a plan, not a blank page.

**(a) Super Admin console extraction — PLAN.** Current state: the platform surface is a guarded route inside web-admin (`PlatformWorkspacesView`, platform-scoped APIs), which Phase D already isolated logically (platform guard, platform-only endpoints, zero operator membership in client workspaces). Extraction plan: (1) inventory the platform-only routes/components (workspaces list/onboard, platform settings) — they share the web-admin API client and Theme 2 tokens; (2) create `super-admin/` as a second Vite app that imports the shared client/types via a small shared package folder rather than copy-paste; (3) move (not duplicate) the platform views, leaving web-admin with no platform bundle code; (4) separate Vercel project + its own env (API base only), platform login only. **Why not started here**: step 2–3 restructure the frontend build and cannot be validated files-only (no build, no browser); a half-moved scaffold would break the currently-green web-admin. Estimated: one focused session with a verify run.

**(b) Platform MFA — DESIGN.** Fits the existing auth patterns as follows: TOTP (RFC 6238) for `User.isPlatformAdmin` accounts only. Schema (hand-written migration, `migrate deploy`): `mfaSecretEncrypted String?` (AES-256-GCM with the existing device-key KEK pattern from Phase B), `mfaEnabledAt DateTime?`, `mfaRecoveryCodesHash String[]` (bcrypt, single-use). Flow: enrolment from the platform console (secret shown once as otpauth URI; confirm with a live code before `mfaEnabledAt` is set); login issues a short-lived (5 min) `mfaChallenge` instead of a session when MFA is on — mirroring the existing `mustChangePassword` gate and `PasswordChangeGuard` pattern — `POST /auth/mfa/verify` exchanges challenge + TOTP/recovery code for the real `AuthSession`; failed attempts feed the existing `failedLoginAttempts`/`lockedUntil` lockout. Step-up: workspace deletion and gate sign-off endpoints re-require a fresh code. **Why not implemented here**: it changes the login path for the only platform admin account; landing it without e2e coverage of the full login/challenge/session flow in the same change risks locking Talha out of production. It should be one dedicated change with e2e tests, not the tail of this phase.

## Files changed (complete list)

**New**: `payroll/payroll-golden.spec.ts`, `payroll/payroll-rules.ts`, `payroll/payroll-rules.spec.ts`, `payroll/payroll-shared.ts`, `payroll/payroll-run.service.ts`, `payroll/payslip.service.ts`, `payroll/payroll-wps.service.ts`, `payroll/payroll-eosb.service.ts`, `payroll/payroll-anomaly.service.ts`, `workspaces/workspace-members.service.ts`, `workspaces/workspace-lifecycle.service.ts`, `workspaces/workspace-invites.service.ts`, `workspaces/workspace-sso.service.ts`, `workspaces/platform-workspaces.service.ts`, `attendance/attendance-punch.service.ts`, `attendance/attendance-shifts.service.ts`, `attendance/attendance-remote.service.ts`, `attendance/attendance-exceptions.service.ts`, `attendance/attendance-devices.service.ts`, `attendance/attendance-queries.service.ts`, `common/utils/pagination.util.ts`, `common/utils/pagination.util.spec.ts`, `common/services/error-tracking.service.ts`, `common/services/error-tracking.service.spec.ts`, `common/middleware/http-logger.middleware.spec.ts`, `common/throttler/redis-throttler.storage.ts`, `common/throttler/redis-throttler.storage.spec.ts`, `bootstrap/swagger-auth.ts`, `bootstrap/swagger-auth.spec.ts`, `backend/.nvmrc`, `docs/qa/phase-e-report.md` (this file), `docs/qa/gates/phase-e.md`, `PHASE-E-COMMANDS.txt`.

**Rewritten as facades**: `payroll/payroll.service.ts`, `workspaces/workspaces.service.ts`, `attendance/attendance.service.ts`.

**Edited**: `payroll/payroll.module.ts`, `workspaces/workspaces.module.ts`, `attendance/attendance.module.ts`, `attendance/attendance.service.spec.ts` (one spy retarget), `attendance/attendance-queries.service.ts` + `attendance/attendance.controller.ts` (WS4), `leaves/leaves.service.ts`, `leaves/leaves.controller.ts`, `claims/claims.service.ts`, `claims/claims.controller.ts`, `documents/documents.service.ts`, `documents/documents.controller.ts`, `employees/employees.service.ts`, `employees/employees.controller.ts`, `payroll/payroll.controller.ts`, `integrations/integrations.service.ts`, `integrations/integrations.controller.ts`, `workspaces/workspaces.controller.ts`, `common/middleware/http-logger.middleware.ts`, `common/filters/http-exception.filter.ts`, `common/common.module.ts`, `bootstrap/configure-app.ts`, `config/configuration.ts`, `app.controller.ts`, `app.module.ts`, `main.ts`, `render.yaml`, and the two status-doc copies.

**No schema change, no migration in Phase E.** One conditional new dependency: `ioredis`, only used when `REDIS_URL` is set (see WS6).

## Deliberate partials / deviations

- Rules engine as versioned code config, not a DB table (WS3 — justified there).
- Pagination is capability-additive with historical defaults preserved, rather than a breaking switch to a single `{items,total}` envelope (WS4) — the already-paginated endpoints keep their existing page/pageSize shapes.
- Error tracking speaks the Sentry wire protocol directly instead of adding `@sentry/node` (WS5) — no account, no SDK, no-op by default.
- WS8 not started (plan + design only) — see WS8.
- Render health-check path changed to liveness (WS7) — deliberate and reversible in one line; flagged here and in render.yaml comments.

## Verification

- **Agent-run (VM harness, real code)**: 130 tests / 14 suites green — payroll golden + rules (against pre- and post-split code), full existing workspaces suite, attendance suites (incl. the retargeted offline-sync spec), claims/documents/employees existing suites against WS4-modified services, pagination util (9), error-tracking (5), throttler storage (3), swagger-auth (6), http-logger helpers (4), configuration spec. Targeted `tsc` clean on the self-contained WS5/WS6 files; the throttler storage was checked against the real @nestjs/throttler 5.2.0 package (which caught and fixed a non-exported type import).
- **Read-back**: every file written to the Mac was byte-count matched; the payroll/workspaces/attendance split files and facades were additionally diffed against the harness-executed copies.
- **NOT verified (Talha's run)**: full-backend `tsc --noEmit`, `nest build`, backend e2e suites, mobile/web-admin suites, `verify:all` as a whole, the Redis Lua script against a live Redis, Swagger basic-auth in a running server, and the new health endpoints over HTTP. `PHASE-E-COMMANDS.txt` sequences exactly these.

## Commands for Talha

See `Mac-HR/PHASE-E-COMMANDS.txt` (Step 0 installs `ioredis` — optional but recommended so the Redis path is compiled and ready; then targeted tests, full verify, and the commit grouping).
