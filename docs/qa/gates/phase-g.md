# Phase G — Approval Record: Performance Management

- **Approver**: Talha
- **Date/time**: drafted on 2026-12-01; approved by Talha in chat on 2026-12-01 — **Decision: APPROVED**
- **Phase**: G — performance management: goals/OKRs (company → team → individual), review cycles with a staged state machine, self + manager evaluations, 360 feedback, HR calibration, release-gated employee visibility, web-admin Performance view, mobile employee Performance screen (plus demo seed and QA/journey/setup-wizard/password-flow/e2e fixes)
- **Commit**: d1fafff358a0713edde93aac756ec77ebe613b2e
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: —
- **Automated evidence**: Full `npm run verify:all` ALL GREEN on 2026-12-01 against this build: mobile typecheck + 77/77 tests PASS; backend typecheck + build + 36/36 unit suites (293/293 tests) PASS + 17/17 isolated-DB e2e suites (118/118 tests, including `phase-g-performance.e2e-spec.ts` GG-01…GG-07, ADM-02, GC-02) PASS; web-admin 12/12 test files (62/62 tests) + `tsc && vite build` PASS.
- **Manual checklist**: rows below (PRD-next-phases.md §Phase G)
- **Open defects**: none known.
- **Decision**: APPROVED
- **Conditions / notes**: Nothing here is deployed; the production database is untouched. **This phase DOES add schema**: one hand-written migration (`20261201120000_phase_g_performance`) — 4 tables, 4 enums, 4 new NotificationType values — applied with `migrate deploy` only, never `migrate dev`, and **never accept a Prisma schema reset**. **Manual rows GG-08/GG-09 were NOT run; this approval records Talha's written acceptance of deferred verification for them before any production deployment — they are not marked passed.**

## What Phase G consists of

**Goals/OKRs:** `PerformanceGoal` at COMPANY / TEAM (branch/department) / INDIVIDUAL level with parent linkage, measurable target (text and/or numeric with progress), weight, period, status. Role rules in the service: HR manages all; managers manage their own team's and their reports'; employees manage their own (progress-only on goals given to them by HR/their manager).

**Review cycles:** HR-created, state machine `DRAFT → SELF_REVIEW → MANAGER_REVIEW → CALIBRATION → RELEASED → CLOSED`, forward-only one step at a time, illegal transitions rejected (400) in the service. Entering SELF_REVIEW snapshots one evaluation row per ACTIVE workspace member; entering RELEASED backfills un-calibrated finals from the manager rating.

**Evaluations:** self + manager evaluation per employee per cycle (ratings 1–5 + comments), stage-gated (self only in SELF_REVIEW, manager only in MANAGER_REVIEW, and only for direct reports — `User.managerId` convention).

**Calibration:** HR adjusts final ratings during CALIBRATION only, audit-trailed (`PERFORMANCE_EVALUATION_CALIBRATED` with previous + new rating).

**Visibility (the P0 of this phase):** responses are shaped per viewer in the service — an employee's payload physically omits manager/final fields until the cycle is RELEASED; peers get 404 on each other's evaluations and goals; submitted 360 feedback is visible to HR and the subject's manager only (the subject never sees raw peer feedback); every query is workspace-scoped and cross-tenant access is 404.

**Notifications:** cycle stage changes and feedback requests go through NotificationsService (in-app row + PUSH outbox event, idempotency-keyed) — never inline sends. Four new NotificationType values ride in the migration.

**Surfaces:** backend API + 24 unit tests + e2e spec (GG-01…GG-07); web-admin Performance view (cycles, stage advance, calibration screen, goals) on the existing routing/API-client/Toast patterns; mobile employee Performance screen (my goals, self-review form, released results, my 360 requests).

Full detail: `docs/qa/phase-g-report.md`.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| GG-01 | PASS | Cycle state machine: HR-only advance, forward-only one step, illegal skip = 400, participant snapshot on SELF_REVIEW — unit spec + e2e GG-01 (`verify:all` green 2026-12-01) |
| GG-02 | PASS | Self-review submission + pre-release hiding (employee payload has no manager/final fields) — unit spec + e2e GG-02 (`verify:all` green 2026-12-01) |
| GG-03 | PASS | Manager evaluations restricted to direct reports (non-report = 403) — unit spec + e2e GG-03 (`verify:all` green 2026-12-01) |
| GG-04 | PASS | Calibration (HR-only, CALIBRATION stage, audit-trailed) then release — employee sees manager + final result only after RELEASED — unit spec + e2e GG-04 (`verify:all` green 2026-12-01) |
| GG-05 | PASS | Cross-tenant isolation: a cycle in another workspace is 404 for get/list/advance — unit spec + e2e GG-05 (`verify:all` green 2026-12-01) |
| GG-06 | PASS | 360 feedback: assigned reviewer only (others 404), duplicate request = 409, feedback list closed to employees/peers (403) — unit spec + e2e GG-06 (`verify:all` green 2026-12-01) |
| GG-07 | PASS | Goals: employee manages own individual goals; a peer's individual goal is hidden in lists and 404 by id — unit spec + e2e GG-07 (`verify:all` green 2026-12-01) |
| GG-08 | NOT RUN | Manual end-to-end flow (Talha): HR creates + opens a cycle in web-admin → employee submits self-review on mobile → manager evaluates → HR calibrates in web-admin → cycle RELEASED → employee sees manager + final result on mobile (checklist in `PHASE-G-COMMANDS.txt`) |
| GG-09 | NOT RUN | Manual peer-visibility spot check (Talha): as a second employee, confirm no screen (mobile or web) shows the first employee's ratings, evaluation or feedback |

## Deferred / deviated from the PRD scope (marked deliberately)

- **Subject never sees raw 360 feedback** (even after release): the manager folds peer input into the manager evaluation. Stricter reading of the PRD's peer-visibility rule; reversible by a deliberate product decision. (Report, Deviations.)
- **Participants snapshotted at SELF_REVIEW entry**, not at cycle creation; mid-cycle joiners get their evaluation row lazily on first self-review submit.
- **Web ESS/MSS for performance** (Phase D's open product item) is unchanged: the web-admin Performance view is an HR surface; employees use the mobile screen. Managers evaluate from the backend API today — a dedicated manager web screen is not in this phase.
- **Super Admin extraction + platform MFA (Phase E WS8)** remain unstarted, as before.

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature: Talha (approved in chat)
- Date: 2026-12-01

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
