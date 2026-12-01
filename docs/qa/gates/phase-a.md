# Phase A — Manual Approval Record (Tenant Isolation)

- **Approver**: Talha
- **Date/time**: 2026-11-28T16:52:00+05:00
- **Phase**: A (Truth, Gates & Tenant Isolation — backend tenant-scoping slice)
- **Commit**: 4644b4165717146c4d8034c8d1fe000c77c4e897
- **Build**: Local `development` branch (no EAS build; backend + Expo + Vite admin from source)
- **Environment**: staging
- **Device**: iOS Simulator + Physical Android / Chrome Web Admin
- **Automated evidence**: `npm run verify:all` on this SHA — mobile 66/66 passed; backend 23 suites 168/168 unit + 13 suites 95/95 isolated-DB E2E + clean `nest build`; web-admin 9 files 49/49 + production `vite build` succeeded
- **Manual checklist**: rows below; Phase A scope remaining outside this record is listed under Conditions
- **Open defects**: none blocking; see Conditions for unexecuted Phase A items
- **Decision**: APPROVED
- **Conditions / notes**: Approved verbally by Talha on 2026-11-28 for this push. This record covers the tenant-isolation implementation and its automated evidence only. It does **not** close the full Phase A exit gate in [PRD-next-phases.md](../../prd/PRD-next-phases.md): the per-module Prisma isolation table, the dedicated two-workspace cross-tenant API probe suite, the browser-agent dual-session E2E, the `User.managerId`/`reportsToId` vs `Membership.reportsToMembershipId` dedup, and the G9/G10 signatures are still outstanding and belong to a follow-up gate.

## Delivered in this commit range

- `backend/prisma/migrations/20261128140000_phase_a_tenant_isolation`: per-workspace uniques for `PayrollRun` (`workspaceId_period`) and `Branch`, `workspaceId` on `CompanyHoliday` / `ReimbursementPolicy` / `IntegrationConfig`, plus workspace and user-data indexes.
- Membership-role authorization in `jwt.strategy.ts` normalized to the `UserRole` vocabulary, enforced by `roles.guard.ts` / `current-user.decorator.ts`.
- Workspace-scoped reads and writes with fail-closed behavior (no workspace context → `403`) across attendance, audit-logs, branches, claims, copilot, directory, documents, employees, employment-changes, integrations, leaves, notifications, payroll.
- Tenant threading through the integration outbox paths (`dispatchTeamsAdaptiveCard`, `syncOutlookCalendarEvent`, `executeOutboxDelivery`, `retryFailedOutboxEvents`) and provider validation before the tenant-config branch.
- Mobile and Web Admin UI updates for workspace context, plus `docs/prd/PRD-next-phases.md`.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| ISO-01 | PASS | Workspace context is mandatory on tenant routes — `employees.service.ts:190`, `employment-changes.service.ts:32/:225`, `audit-logs.service.ts:17`, `documents.service.ts:213/:310`, `attendance.service.ts:707` each throw `ForbiddenException` without it; covered by unit specs in the matching `.spec.ts` files |
| ISO-02 | PASS | Per-workspace `PayrollRun` / `Branch` uniqueness and `workspaceId` columns applied via `20261128140000_phase_a_tenant_isolation`; `prisma migrate status` reports no pending migrations |
| ISO-03 | PASS | Claims approval/rejection checks the payroll-period lock scoped by `workspaceId` (`claims.service.ts:327/:638`) — `claims.service.spec.ts` |
| ISO-04 | PASS | Reimbursement policy and integration config resolved per tenant with global fallback — `phase11-payroll-integrations.e2e-spec.ts`, `phase12-claims-vault.e2e-spec.ts` |
| ISO-05 | PASS | Workspace switching / membership isolation regression set — `phase13-multitenant-workspaces.e2e-spec.ts` (incl. legacy null-workspace backfill claim) |
| ISO-06 | PASS | Platform control plane stays separate from client workspaces — `phase14-platform-admin.e2e-spec.ts` |
| ISO-07 | PASS | Tenant-scoped admin surfaces exercised end to end (employees, leaves, attendance review, audit log query) — `employees.e2e-spec.ts`, `leave-v2.e2e-spec.ts`, `attendance-day.e2e-spec.ts`, `admin-console.e2e-spec.ts` |
| ISO-08 | NOT RUN | Dedicated two-workspace cross-tenant probe of every list/detail endpoint (403/404 + zero leakage) — deferred to the Phase A closure gate |
| ISO-09 | NOT RUN | Browser-agent dual-session verification (HR Admin of workspace A vs B) — deferred |
| ISO-10 | NOT RUN | Per-module Prisma query isolation table — deferred |

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed below with my written acceptance.

- Signature: Talha
- Date: 2026-11-28

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
