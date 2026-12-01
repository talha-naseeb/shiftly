# Phase G — Performance Management: Report

- **Date**: 2026-12-01
- **Branch**: `development` (working tree, **nothing committed** — left for Talha's commit steps in `PHASE-G-COMMANDS.txt`)
- **PRD scope**: PRD-next-phases.md §Phase G — Goal/OKR records (company → team → individual), review cycles, self + manager evaluations, 360 feedback, ratings calibration by HR, results visible to the employee (mobile + web).
- **Access**: Mac files-only link. No shell, git, npm, or migrations were run **on the Mac** by the agent. Every changed/created file was read back after writing (Mac copies of the service/controller/DTO diffed byte-identical against the intended content; App.tsx ×2, Sidebar, backendApi diffs show exactly the intended changes and nothing else).
- **Verification the agent DID run**: a VM Jest harness executing the **real** `PerformanceService` code (copied verbatim) against an in-memory Prisma fake with stubbed `@prisma/client` enum values (the Phase E harness approach): **24/24 unit tests PASS** — state machine, participant snapshot, release backfill, per-viewer shaping, peer 404s, calibration rules, goal rules, feedback rules. The harness caught one real design bug before shipping (goal-owner edit rights — see Deviations). The Prisma schema was validated by inspection plus a scripted cross-check (every named relation appears exactly twice — definition + back-relation; 4 Performance models present). **The Prisma CLI could not be run in the VM** (the @prisma/engines download fails with ECONNRESET from this network — three attempts), so `prisma generate` / `prisma validate` evidence must come from Talha's run (Step 2 of the commands file).

## What was built

### Schema + migration (`backend/prisma/schema.prisma`, `backend/prisma/migrations/20261201120000_phase_g_performance/migration.sql`)

Four new models, all workspace-scoped:

- **PerformanceCycle** — name, periodStart/periodEnd, `status` (enum below), createdBy, releasedAt/closedAt.
- **PerformanceGoal** — `level` COMPANY/TEAM/INDIVIDUAL, title/description, measurable target (`target` text and/or `targetValue`/`currentValue`/`unit`), `weight`, `period` label, `status`, owner (individual), branch + department (team), `parentId` self-hierarchy (company → team → individual roll-up), optional `cycleId`.
- **PerformanceEvaluation** — one row per (cycle, employee), `@@unique([cycleId, userId])`: self rating/comments/submittedAt, manager rating/comments/submittedAt (+ managerId), final rating/comments + calibratedById/calibratedAt.
- **PerformanceFeedback** — 360 requests: subject, reviewer, requestedBy, status REQUESTED/SUBMITTED, rating/comments, `@@unique([cycleId, subjectUserId, reviewerUserId])`.

Plus four `NotificationType` values (`PERFORMANCE_CYCLE_OPENED`, `PERFORMANCE_MANAGER_REVIEW_DUE`, `PERFORMANCE_RESULTS_RELEASED`, `PERFORMANCE_FEEDBACK_REQUESTED`) added via `ALTER TYPE ... ADD VALUE IF NOT EXISTS`, and back-relations on Workspace/User/Branch. The migration SQL is hand-written in the exact style of the Phase B migration (CreateEnum → AlterEnum → CreateTable → CreateIndex → AddForeignKey, Prisma-conventional names). **Applied by Talha with `migrate deploy` only, against the LOCAL database.**

### Backend module (`backend/src/modules/performance/`, registered in `app.module.ts`)

`performance.service.ts` (~1,230 lines), `performance.controller.ts`, `performance.module.ts`, `dto/performance.dto.ts`, following the claims/leaves conventions exactly: workspaceId fail-closed, cross-tenant by-id = 404, `User.managerId` manager scope, `RolesGuard` + `@Roles` coarse gating with fine rules in the service, shared pagination util, AuditService trail, NotificationsService (persist + PUSH outbox) for stage changes — never inline sends.

**Cycle state machine** (service-enforced, forward-only, one step):

```
DRAFT → SELF_REVIEW → MANAGER_REVIEW → CALIBRATION → RELEASED → CLOSED
```

- Entering **SELF_REVIEW** snapshots participants: one evaluation row per ACTIVE workspace member (idempotent `createMany skipDuplicates`), and notifies every participant (`PERFORMANCE_CYCLE_OPENED`).
- Entering **MANAGER_REVIEW** notifies each manager who has reports in the cycle (`PERFORMANCE_MANAGER_REVIEW_DUE`).
- Entering **RELEASED** stamps `releasedAt`, backfills `finalRating = managerRating` for rows HR did not calibrate, and notifies all participants (`PERFORMANCE_RESULTS_RELEASED`).
- Stage-gated writes: self-evaluation only in SELF_REVIEW; manager evaluation only in MANAGER_REVIEW; calibration only in CALIBRATION; feedback requests creatable and submittable in SELF_REVIEW / MANAGER_REVIEW / CALIBRATION only.
- Ratings are integers 1–5 (DTO-validated).

**Visibility matrix (as implemented and unit-tested)**:

| Viewer | Goals | Evaluations | 360 feedback |
|---|---|---|---|
| HR admin / platform admin | whole workspace | whole workspace, full shape | whole workspace |
| Manager | company + own team (department/branch match) + own & reports' individual | own row (self-shaped) + direct reports' rows (full) | about own reports only |
| Employee | company + own team + own individual | **own row only**; manager/final fields **physically omitted** until the cycle is RELEASED, then included | own assigned requests only (as reviewer); the cycle feedback list endpoint is closed to employees entirely (403 at the guard) |
| Peer | never another's individual goal (404) | never (404 by id; lists contain only the caller's row) | never browsable; only the assigned reviewer can see/submit their own request |
| Other workspace | 404 | 404 | 404 |

Calibration is HR-only and audit-logged (`PERFORMANCE_EVALUATION_CALIBRATED` with previous + new final rating; cycle create/advance, manager evaluation, goal create/delete are also audited).

**API surface** (`/api/performance`): cycles CRUD + `POST /cycles/:id/advance`; `GET /cycles/:id/evaluations` + `GET /cycles/:id/evaluations/:userId` (role-shaped), `PUT /cycles/:id/evaluations/self`, `PUT /cycles/:id/evaluations/:userId/manager`, `PATCH /cycles/:id/evaluations/:userId/calibrate`; goals `GET/POST /goals`, `GET/PATCH/DELETE /goals/:id`; feedback `POST /cycles/:id/feedback-requests`, `GET /cycles/:id/feedback` (HR/manager), `GET /feedback/my-requests`, `PUT /feedback/:id/submit`.

**Tests shipped**: `performance.service.spec.ts` — 24 unit tests (in-memory Prisma fake; the same file that passed 24/24 in the agent's VM harness) — and `backend/test/phase-g-performance.e2e-spec.ts` — GG-01…GG-07 over real HTTP in the phase-c e2e style (state machine + role gates, full review flow with release-gated visibility, cross-tenant 404, 360 rules, goal privacy).

### Web-admin (`web-admin/src/`)

- `api/performanceApi.ts` — typed client in the employeesApi style (unwrap + server-message errors), including the client-side mirror of the state machine for the advance button.
- `components/PerformanceView.tsx` — self-managed view (registered in `App.tsx`'s self-managed exemption list, lazy-loaded, `performance` tab added to `Sidebar.tsx` AdminTab + Governance nav with the lucide `Target` icon, and to `router.ts` VALID_TABS): cycles list with create-cycle form and one-click stage advance; per-cycle evaluations table; **calibration screen** (final-rating editing appears when the cycle is in CALIBRATION); goals list + create form (level-aware: department for TEAM, employee picker for INDIVIDUAL via the existing employees API). All outcomes go through the shared `useToast()`.

### Mobile (`src/`)

- `services/backendApi.ts` — appended Phase G section (cycles, my evaluations, self-review submit, goals, progress update, my feedback requests, feedback submit) using the existing `request()` helper. Append-only diff verified.
- `screens/PerformanceScreen.tsx` — employee screen in the AttendanceScreen pattern (colors/lang/onBack, toastBus): my cycles with the self-review form during SELF_REVIEW, released results (manager + final) only when the backend releases them, my goals with add-goal + progress update, and 360 requests assigned to me with a submit form that states feedback is visible to the manager/HR only.
- Wiring: `'performance'` added to `ActionModuleId` (zenhr.ts) and `INITIAL_ACTIONS` (mockData.ts, Feather `target` icon — visible to all roles per the dashboard filter convention); `App.tsx` routes it to the full screen like approvals/attendance (diff verified: exactly the 4 intended edits).

## Deviations / deliberate choices

- **The subject never sees raw 360 feedback** — not even after release. The manager folds peer input into the manager evaluation; the subject sees the released manager/final result. This is the stricter reading of "a peer's feedback is visible to the manager/HR, NOT browsable by other peers", and it is how real 360 tools behave. Flagged here so Talha can reverse it deliberately if he wants subjects to read anonymised peer comments after release.
- **Goal edit rights**: a goal's creator manages it fully; HR manages all; a manager manages own-team/report goals; an employee who was *given* a goal by HR/their manager can only report progress (`currentValue`/`status`) on it, while a goal an employee created for themselves is fully theirs. (The harness caught the first cut conflating creator and owner; the rule above is the shipped, tested one.)
- **Participants are snapshotted at SELF_REVIEW entry**, not at cycle creation — membership changes while a cycle is DRAFT are therefore honoured. Someone who joins mid-cycle gets an evaluation row lazily on their first self-review submit (upsert), so nobody is locked out.
- **Manager evaluations by HR**: HR may submit a manager evaluation on a manager's behalf (recorded against the subject's actual manager); the audit trail records the actor.
- **Super Admin console / platform MFA (Phase E WS8)** remain untouched — still a separate, deliberate piece of work.

## NOT verified (Talha's run — `PHASE-G-COMMANDS.txt`)

1. `npx prisma generate` + `npx prisma migrate deploy` against the local DB (first real exercise of the schema + hand-written migration).
2. The unit spec inside the real backend (`npx jest src/modules/performance`) and the e2e spec (`phase-g-performance`) against the real test DB.
3. Full `npm run verify:all` (mobile typecheck + tests, backend typecheck/tests/build/e2e, web-admin tests + build) — this is also the first real typecheck of the new web-admin view and mobile screen.
4. The manual browser/mobile flow (checklist at the end of the commands file): HR opens a cycle → employee self-review on mobile → manager evaluates → HR calibrates → employee sees the final result; peer-visibility spot check.

## Risks flagged honestly

- **Schema/migration correctness rests on inspection + the harness until Step 2 runs.** If `prisma generate` or `migrate deploy` errors, the likely suspects are a relation-name mismatch in `schema.prisma` or an FK/index name in the migration — send the error to Muse before improvising; **never accept a schema reset**.
- The e2e spec creates its second workspace directly via Prisma (`workspace.create` with name+slug only, relying on column defaults) — if the test DB enforces anything more, GG-05's setup is the place it will surface.
- Web-admin's goal owner picker depends on `GET /employees/admin`; if that call fails the picker is empty (the view degrades gracefully and HR can still create company/team goals) — the evaluations/calibration flow does not depend on it.
- Mobile: the dashboard action is visible to all roles (codebase convention for actions without a permission-map entry). Managers opening it see their own performance data only — the screen deliberately picks the signed-in user's own evaluation row out of the manager-visible list.
