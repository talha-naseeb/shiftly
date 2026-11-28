# Phase A (closure) — Approval Record: Cross-Tenant Isolation Probe

- **Approver**: _(awaiting Talha)_
- **Date/time**: 2026-11-28 (drafted)
- **Phase**: A closure — tenant-isolation proof + error-surface hardening
- **Commit**: _fill in the SHA of the last non-gate commit before pushing, then set Decision: APPROVED_
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: Chrome / Safari Web Admin, iOS Simulator, physical Android
- **Automated evidence**: `npm run verify:all` on this range — backend 23 suites 168/168 unit + 14 suites 99/99 isolated-DB E2E (incl. `phase-a-tenant-isolation.e2e-spec.ts`), clean `nest build`; web-admin 49/49 + `vite build`; mobile typecheck + 70/70 harness tests
- **Manual checklist**: rows below
- **Open defects**: ISO-09 (browser-agent dual-session) not yet executed
- **Decision**: PENDING

## Commits covered

| SHA | Change |
|---|---|
| `20ddca9` | `fix(errors)`: unreachable-database failures no longer leak Prisma text, source paths or the DB host to the client; 503 `DATABASE_UNAVAILABLE` + dismissible toast for availability errors |
| `47c5392` | `test(phase-a)`: cross-tenant isolation probe + workspace scoping of the employee checklist endpoints |
| `a8e96b4` | `fix(build)`: EAS `production` set `EXPO_PUBLIC_API_URL`, a key no client reads, so store builds would have shipped pointed at `localhost:4000`; retired duplicates removed, `web-admin/.env.example` no longer bypasses the Vite proxy, select focus ring matches the brand palette |
| `219920d` | `build(test)`: mobile test harness typechecks with Node globals without leaking them into app code |
| `f9596b6` | `feat(phase16)`: mobile Tasks modal reads the tenant-scoped `/employees/checklist` route instead of mock data, and is read-only (toggling stays in the Web Admin role-guarded console); the self route is added to the probe list set |

## What the probe proves

`backend/test/phase-a-tenant-isolation.e2e-spec.ts` seeds two tenants (default workspace `macquires` as A, a registered `BUSINESS` workspace as B) and, as tenant B:

- Reads **44 list endpoints** — asserts none of the ~20 harvested tenant-A identifiers (users, memberships, branch, attendance day/record, leave, payroll run, claim, document, shift, task, invite ids) appears in any response body.
- Addresses **11 detail routes** with a real tenant-A id — asserts `403`/`404`, never `200`.
- Attempts **17 mutations** (patch/delete employee, branch, claim, document, leave, payroll run; workspace switch/convert; platform workspace patch) — asserts none returns `2xx`/`5xx`, then re-reads the rows and asserts `branch.name`, `employee.department`, `employee.isActive` and `claim.status` are unchanged. 16 of 17 reached the tenant guard; only `POST /api/employees/:id/deactivate` was stopped earlier by DTO validation.
- Confirms tenant A still sees its own data, so the isolation assertions are not vacuous.

## Defect found and fixed by the probe

`GET /api/employees/:id/checklist` returned **HTTP 200 to a foreign tenant** (empty array — an employee-existence oracle), and `POST /api/employees/:id/checklist` plus `PATCH /api/employees/:id/checklist/:taskId` created/toggled tasks using the caller's `workspaceId` with only a global `user.findUnique` existence check — a **cross-tenant write**. All three now resolve the caller's workspace and require an ACTIVE `Membership` for the target employee (`employees.service.ts` `requireChecklistScope`), so a foreign employee id yields `404`.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| ISO-08 | PASS | Two-workspace cross-tenant probe of every list/detail/mutation route with zero leakage — `backend/test/phase-a-tenant-isolation.e2e-spec.ts`, 4/4 tests green |
| ISO-10 | PASS (by probe) | The per-module Prisma query table is replaced by the executable probe as the durable artifact; a route that gains an unscoped query fails ISO-08 instead of going stale in a spreadsheet |
| ERR-01 | PASS | Backend down / DB unreachable shows a friendly 503 + toast, never raw Prisma text, in the web admin login |
| ERR-02 | NOT RUN | Same check on the mobile app sign-in screen (manual, physical device) |
| ISO-09 | NOT RUN | Browser-agent dual-session walkthrough (HR Admin of A and B in separate sessions) — still required before Phase A is closed |

## Still outstanding for the full Phase A exit gate

- ISO-09 browser-agent dual-session E2E and ERR-02 on mobile.
- Gate G9 (Phase 14) and G10 (Phase 15) signatures, per `docs/prd/PRD-next-phases.md`.
- `User.managerId` / `reportsToId` vs `Membership.reportsToMembershipId` dedup — **deliberately postponed**: a schema migration on employee data with no user-visible benefit, and the isolation probe shows the duplicate fields are not a leak path.
- Postgres Row-Level Security — **decided against** for now: application-level fail-closed scoping plus this probe is the enforcement; RLS needs per-query `SET LOCAL` plumbing through Prisma.

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature:
- Date:

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
