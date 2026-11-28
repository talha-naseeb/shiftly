# Phase A (closure) — Approval Record: Cross-Tenant Isolation Probe

- **Approver**: Talha
- **Date/time**: 2026-11-29T04:25:00+05:00
- **Phase**: A closure — tenant-isolation proof + error-surface hardening
- **Commit**: 9c8c442eee9cb69f9400d82e42a0fef9f6d5d872
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: Chrome / Safari Web Admin, iOS Simulator, physical Android
- **Automated evidence**: `npm run verify:all` re-run green on 2026-11-29 (exit 0) — backend 23 suites 168/168 unit + 14 suites 99/99 isolated-DB E2E (incl. `phase-a-tenant-isolation.e2e-spec.ts`), clean `nest build`; web-admin 11 files 59/59 + `vite build`; mobile typecheck + harness tests
- **Manual checklist**: rows below
- **Open defects**: none blocking. ERR-02 (mobile sign-in under an outage) is still a manual device check; findings F3–F9 from the browser-agent run are polish items tracked in [browser-agent-test-report-2026-11-29.md](../browser-agent-test-report-2026-11-29.md)
- **Decision**: APPROVED
- **Conditions / notes**: Approved verbally by Talha on 2026-11-29 for this push to `development` only. Nothing in this range is deployed — the mobile and web clients still point at the local backend, and the production database is untouched until the deploy-ready gate.

## Commits covered

| SHA | Change |
|---|---|
| `20ddca9` | `fix(errors)`: unreachable-database failures no longer leak Prisma text, source paths or the DB host to the client; 503 `DATABASE_UNAVAILABLE` + dismissible toast for availability errors |
| `47c5392` | `test(phase-a)`: cross-tenant isolation probe + workspace scoping of the employee checklist endpoints |
| `a8e96b4` | `fix(build)`: EAS `production` set `EXPO_PUBLIC_API_URL`, a key no client reads, so store builds would have shipped pointed at `localhost:4000`; retired duplicates removed, `web-admin/.env.example` no longer bypasses the Vite proxy, select focus ring matches the brand palette |
| `219920d` | `build(test)`: mobile test harness typechecks with Node globals without leaking them into app code |
| `f9596b6` | `feat(phase16)`: mobile Tasks modal reads the tenant-scoped `/employees/checklist` route instead of mock data, and is read-only (toggling stays in the Web Admin role-guarded console); the self route is added to the probe list set |
| `2dae579` | `docs(qa)`: this approval record drafted with the probe evidence |
| `31c7400` | `feat(web-admin)`: stacked toast layer (`ToastProvider` + `useToast`) so action outcomes surface without a page reload |
| `3e6231c` | `feat(web-admin)`: workspace/SSO and platform-tenant mutations reported through the toast layer |
| `e9ffae1` | `feat(mobile)`: floating toast host driven by a small event bus, replacing silent action feedback |
| `eca37ae` | `feat(mobile)`: clock-in / clock-out confirmations raised as toasts |
| `9c8c442` | `fix(web-admin)`: branch validation no longer blocked by native `required` (new `branchForm` service + localized inline error) and employee/branch mutations (create, edit, deactivate/reactivate, employment change, branch delete) now emit success and error toasts; Phase A browser-agent report committed |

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
| ERR-01 | PASS | Backend down / DB unreachable shows a friendly 503 + toast, never raw Prisma text, in the web admin login — re-verified live by Talha on 2026-11-29 with `:4000` stopped |
| ERR-02 | NOT RUN | Same check on the mobile app sign-in screen (manual, physical device) |
| ISO-09 | PASS | Browser-agent dual-session walkthrough on `localhost:3001`, 2026-11-29 — Tenant A admin vs Tenant B admin, isolation confirmed both directions on list and detail routes, `/platform` guard enforced. Evidence: [browser-agent-test-report-2026-11-29.md](../browser-agent-test-report-2026-11-29.md) (31 PASS · 3 NOT RUN · 9 findings) |

## Still outstanding for the full Phase A exit gate

- ERR-02 — the outage toast on the mobile app sign-in screen (needs a physical device).
- Findings F3–F9 from the browser-agent run (filter-bar clipping, Copilot free-text intent, cosmetic URL slug, name-split bug, autofill, a11y ids) and toast adoption in `AttendanceView` / `AuditLogsView` / `OverviewView` — Phase D surface polish.
- Gate G9 (Phase 14) and G10 (Phase 15) signatures, per `docs/prd/PRD-next-phases.md`.
- `User.managerId` / `reportsToId` vs `Membership.reportsToMembershipId` dedup — **deliberately postponed**: a schema migration on employee data with no user-visible benefit, and the isolation probe shows the duplicate fields are not a leak path.
- Postgres Row-Level Security — **decided against** for now: application-level fail-closed scoping plus this probe is the enforcement; RLS needs per-query `SET LOCAL` plumbing through Prisma.

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature: Talha (recorded verbally on 2026-11-29 for this push)
- Date: 2026-11-29

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
