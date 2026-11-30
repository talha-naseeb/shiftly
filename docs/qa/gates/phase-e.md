# Phase E — Approval Record: Backend Hardening & Scale

- **Approver**: Talha
- **Date/time**: drafted by the agent on 2026-11-30 — **Decision: PENDING**
- **Phase**: E — backend hardening & scale: payroll golden tests, god-service splits (payroll/workspaces/attendance), versioned payroll rules engine, pagination + range filters, observability (structured logging, health probes, Sentry-compatible error tracking, authenticated production Swagger), Redis throttling with in-process fallback, Render deploy diagnosis
- **Commit**: **PENDING — record the SHA at commit time.** This session's changes are in the working tree, uncommitted. Any SHA written here before the commit exists would be wrong.
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: —
- **Automated evidence**: **AWAITING TALHA'S RUN** — `npm run verify:all` has not been executed against this session's changes (the agent's Mac link is files-only). Agent-side verification is stronger than Phases C/D but is NOT a substitute: the real code of the touched modules was executed in an agent-side Jest harness (real jest/@nestjs packages, stubbed Prisma) — 130 tests / 14 suites green, including the payroll golden spec against pre- and post-split code — plus esbuild syntax checks and read-back/diff verification of every file written to the Mac. The Mac-side typecheck, build, e2e suites and full verify remain outstanding.
- **Manual checklist**: rows below (PRD-next-phases.md §Phase E)
- **Open defects**: Redis Lua script never run against a live Redis (no Redis exists in the verify environment; in-process path is the default everywhere today); WS8 (Super Admin extraction, platform MFA) designed/planned only — not implemented (deliberate, see report)
- **Decision**: PENDING
- **Conditions / notes**: Nothing here is deployed; the production database is untouched. **No schema change and no migration in this phase.** One conditional new dependency: `ioredis`, loaded lazily and only used when `REDIS_URL` is set (Step 0 of `PHASE-E-COMMANDS.txt` installs it so the code path is compiled and ready).

## What Phase E consists of

**Golden safety net first:** `payroll-golden.spec.ts` pins GOSI/EOSB math, a full mixed payroll run, the live payslip preview and the exact WPS bytes for a fixed dataset — written before any payroll code changed and kept green through the split and the rules wiring.

**Splits (no behaviour change):** payroll (1,308 lines), workspaces (1,736) and attendance (1,118) god services became thin facades with identical constructors/signatures over focused sub-services, also registered as providers. Two split defects (a missing attestation dependency; an offline-sync test seam) were caught by running the existing suites against the split and fixed before shipping; one spec spy was retargeted to the composed sub-service.

**Rules engine:** versioned rule sets in code (`SA-2026.1`), resolved per run period; runs pin `ruleVersion` in the existing `gosiPolicyJson` snapshot and payslip breakdowns (no migration); the anomaly guard takes its threshold from the pinned set and gained a GOSI_RATE_MISMATCH check. Current rates produce identical money (golden tests prove it).

**Pagination:** one `?limit=&offset=&from=&to=` convention via `common/utils/pagination.util.ts` across leaves, claims, documents, attendance, employees directory, payroll lists, workspace members and the outbox list — additive only, historical defaults preserved, response shapes unchanged.

**Observability:** structured JSON request logs behind `LOG_FORMAT=json` (human format unchanged by default); `/health` unchanged + new `/health/live` and `/health/ready`; Sentry-compatible `ErrorTrackingService` (no SDK, strict no-op without `SENTRY_DSN`) wired into the exception filter for 5xx; production Swagger requires opt-in **and** Basic-auth credentials, failing closed otherwise.

**Redis throttling:** `RedisThrottlerStorage` implements the installed @nestjs/throttler v5.2 contract; `REDIS_URL` unset → default in-process storage (unchanged behaviour); Redis errors degrade to in-process counters with a throttled warning.

**Render diagnosis + repo fixes:** most likely 11 Nov causes identified (unset `sync:false` DB URLs; deep-check health path; free-plan build pressure; unpinned Node). Repo-side fixes applied: `DEVICE_KEY_ENCRYPTION_SECRET` declared (its absence would crash-loop the NEXT deploy), `NODE_VERSION=20` + `backend/.nvmrc`, health-check path moved to liveness, Phase E optional envs declared `sync: false`. Dashboard checklist is in the report.

Full detail: `docs/qa/phase-e-report.md`.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| E-01 | AWAITING VERIFY | Payroll golden spec passes on the Mac against the split + rules code — `payroll-golden.spec.ts`, `payroll-rules.spec.ts` (agent harness: PASS) |
| E-02 | AWAITING VERIFY | Existing workspaces/attendance suites pass against the facades — `workspaces.service.spec.ts`, `attendance.service.spec.ts`, attestation spec (agent harness: PASS; one spy retargeted, see report WS2) |
| E-03 | AWAITING VERIFY | Claims/documents/employees suites pass against the WS4-paginated services (agent harness: PASS) |
| E-04 | AWAITING VERIFY | New unit specs pass: pagination (9), error-tracking, throttler storage, swagger-auth, http-logger helpers, configuration regression (agent harness: PASS) |
| E-05 | AWAITING VERIFY | Backend typecheck + build clean with Phase E in the tree (`npm run typecheck`, `npm run build` in `verify:all`) |
| E-06 | AWAITING VERIFY | Full regression: `npm run verify:all` exit 0 with this phase's changes in the tree |
| E-07 | NOT RUN | `GET /api/health`, `/api/health/live`, `/api/health/ready` return the documented payloads against the running local backend; `/api/health/ready` returns 503 with the DB stopped (Talha, local) |
| E-08 | NOT RUN | Production-mode boot with `SWAGGER_ENABLED=true` and no credentials leaves docs disabled; with credentials, `/api/docs` demands Basic auth (Talha, local production-mode run) |
| E-09 | NOT RUN | With a real `REDIS_URL` (e.g. Upstash) configured, rate-limit counters are shared across two backend instances and a Redis outage degrades to in-process counters without request errors (no Redis exists yet — run when one is provisioned) |
| E-10 | NOT RUN | Render dashboard checklist completed (report WS7) and the 11 Nov failure stage identified from the deploy logs (Talha, dashboard) |
| E-11 | NOT RUN | `LOG_FORMAT=json` emits one parseable JSON object per request line in the running backend (Talha, local) |

## Deferred / deviated from the PRD scope (marked deliberately)

- **Rules engine storage**: versioned config tables in code, not a DB table — one statutory country today; rate changes should pass code review + golden tests + a gate. The shape maps 1:1 to a future table. (Report WS3.)
- **Pagination shape**: capability added additively with historical defaults preserved instead of a breaking move to a single `{items, total}` envelope; the already-paginated endpoints keep their page/pageSize shapes. (Report WS4.)
- **Error tracking**: Sentry wire protocol implemented directly (envelope HTTP API), no `@sentry/node` dependency and no account required; strict no-op without a DSN. (Report WS5.)
- **WS8 not implemented**: Super Admin console extraction (plan written) and platform MFA (design written) were left unstarted rather than half-done — both need a runnable build/verify cycle in the same change; MFA additionally changes the only platform admin's login path and must land with e2e coverage. (Report WS8.)
- **Render health check** now points at the liveness probe (one-line revert in render.yaml if unwanted). (Report WS7.)

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature:
- Date:

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
