# Journey-Test Loophole Fixes — Report

**Date:** 2026-12-01 (~03:30 PKT) · **Scope:** working tree only on Talha's Mac (`/Users/talhajutt/Desktop/Mac-HR`) — nothing committed, nothing pushed, no migrations.
**Validation:** every changed file was read back on the Mac after editing, and passed a strict TypeScript **syntax** check (`tsc` 5.6.3, per-file). The full build + test run is Talha's `npm run verify:all` — not run here (no shell on the Mac link).

---

## 1. Cross-tenant delivery queue — FIXED (security)

**Root cause:** there are two outbox list paths. The Phase D integrations endpoint (`GET /integrations/admin/outbox`) was already workspace-scoped — but the Payroll page doesn't use it. It uses `GET /queue/jobs` (`backend/src/modules/queue/queue.controller.ts`), whose `list()` took only client query params and called `OutboxQueueService.list()` with **no workspace filter at all** — every HR_ADMIN/SUPER_ADMIN of any tenant received every tenant's FAILED/DEAD jobs, including raw internal error text. `POST /queue/jobs/:id/replay` was likewise unscoped (any tenant could replay any tenant's job by id).

**Fix (server-side, scope from the authenticated session only):**
- `queue.controller.ts` — added the same `outboxScope()` semantics as the integrations controller: platform operator (`isPlatformAdmin`) → unscoped; tenant caller → their session `workspaceId`; no workspace context → **fail closed** (list returns `[]`, replay 404s). Replay now loads the row first and 404s when it belongs to another workspace, so foreign job ids don't even leak existence.
- `outbox-queue.service.ts` — `list()` accepts an optional `workspaceId` and adds it to the Prisma `where` (the `IntegrationOutboxEvent.workspaceId` column already exists, filled by the Phase D trigger — no migration needed).
- **Display sanitization** — `web-admin/src/components/payroll/PayrollToolsSection.tsx`: the panel no longer renders the raw stored `lastError`. A `customerSafeJobError()` mapper shows "Delivery failed — email service unavailable." when the stored error is a transport/config failure (e.g. the `EMAIL_WEBHOOK_URL` string), a generic "Delivery failed." otherwise, and "No error recorded." when empty (EN + AR). Platform-facing views (integrations admin outbox) keep full detail, unchanged.
- **Unchanged, deliberately:** `GET /queue/stats` and `POST /queue/drain`, and the Phase C `GET /integrations/admin/outbox/stats` endpoint behaviour. Note: `/queue/stats` still returns platform-wide counts to tenant callers (numbers only, no tenant data) — flagged here as a conscious residue, per the brief's instruction to keep stats behaviour unchanged.

**Files:** `backend/src/modules/queue/queue.controller.ts`, `backend/src/modules/queue/outbox-queue.service.ts`, `web-admin/src/components/payroll/PayrollToolsSection.tsx`

## 2. Onboard Employee form false validation — FIXED

**Root cause:** `web-admin/src/components/EmployeeFormDrawer.tsx` — the `errors` map was written **only** in `handleSubmit` and never updated afterwards. `setField` changed the draft but left the stale error map untouched, so after a first submit attempt the form kept displaying errors ("Employee ID is required.", "Basic salary must be zero or more.") for fields the user had since filled correctly — and they survived blur because nothing ever recomputed them. The validator itself (`services/employeeForm.ts`) was correct against current values, which is why the same form could submit successfully while showing errors.

**Fix (drawer only; validator and its pinned messages untouched):**
- Added a `hasValidated` flag, set on first submit. From then on, `setField` recomputes `validateEmployeeDraft(nextDraft)` on every change, so the error map always reflects current values: a field edited to a valid value loses its error immediately; a field edited into an invalid value gains one. Before the first submit, no errors are shown (unchanged behaviour).
- Employee ID placeholder `EMP-006` (looked like a pre-filled value) → `e.g. EMP-001` (AR: `مثال: EMP-001`).

**Files:** `web-admin/src/components/EmployeeFormDrawer.tsx`

## 3. Leave policy contradiction — FIXED

**Root cause:** `web-admin/src/components/LeavesView.tsx` — the header badge ("2-Stage Approval Pipeline Active") and subtitle were **hardcoded strings**; the view never read the workspace's `leaveApprovalPolicy` that Company Settings edits.

**Fix:** LeavesView now fetches the current workspace via `fetchCurrentWorkspace()` (the same call the settings page uses) and derives badge + subtitle from the real policy:
- `MANAGER_ONLY` → "Manager Approval Only (1-Step)"
- `MANAGER_THEN_HR` → "2-Stage Approval Pipeline Active"
- `HR_ONLY` → "HR Approval Only (1-Step)" (a third value present in the type, handled rather than mislabelled)
- fetch failure → neutral "Leave Approval Pipeline" (never claims a pipeline the workspace may not use). EN + AR copy throughout. No App.tsx change was needed.

**Files:** `web-admin/src/components/LeavesView.tsx`

## 4. Leftover "MacqHR" user-facing strings — FIXED

**Changed:**
- `backend/src/modules/auth/auth.service.ts` (adminLogin) — "…access the **MacqHR** administration console." → "…access the **Shiftly** administration console."
- `web-admin/src/components/Header.tsx` — Copilot button tooltip `title="MacqHR AI Copilot"` → `"Shiftly AI Copilot"`.
- `backend/src/app.controller.ts` — health/Swagger copy: "Shiftly / MacqHR Backend is operational." → "Shiftly Backend is operational."; `service: 'Shiftly / MacqHR Enterprise API'` → `'Shiftly Enterprise API'`.
- `backend/src/main.ts` — Swagger page title `'Mac-HR API Documentation'` → `'Shiftly API Documentation'`.

**Swept and clean:** every other file under `backend/src` and `web-admin/src` likely to carry user-facing copy (all components incl. workspaces/payroll subfolders, notifications/invites/copilot/payslip/performance/leaves/claims/documents/employees services, API clients, mock data) was read and grepped — no other user-facing "MacqHR" strings found.
**Deliberately left (internal, per brief):** the `Mac-HR Backend running…` server log line in `main.ts`, README/SPRINT_PLAN docs, package/DB names, internal identifiers (e.g. the mobile app's `MacqHRApp` component), comments, and test fixtures.

**Files:** `backend/src/modules/auth/auth.service.ts`, `backend/src/app.controller.ts`, `backend/src/main.ts`, `web-admin/src/components/Header.tsx`

## 5. Dashboard payroll figure disagrees with Payroll page — FIXED

**Root cause:** `backend/src/modules/payroll/payroll-run.service.ts`, `getCompanyPayrollSummary()` — the stored run was only consulted **when the caller passed an explicit period**; the dashboard's `fetchAdminPayrollSummary()` passes none, so it fell through to a live projection computed from *current* employee salaries (ignoring the run's snapshotted GOSI/unpaid-leave/overtime totals — and returning nothing useful when that projection path produced zeroes). The Payroll page shows the run's snapshotted totals, hence 0.00 vs 18,647.50 SAR.

**Fix:** the summary now always resolves the period (`normalizePeriod` defaults to the current month) and, if a run exists for the caller's workspace in **any** state (PREPARED / REVIEWED / LOCKED), returns `formatPayrollRunResponse(run)` — byte-for-byte the same totals object the Payroll page renders (net = `totalNetDisbursedSar` on both sides). If no run exists for the month, it returns honest zeroes (0.00) instead of a salary projection. The payroll golden spec does not pin the old projection behaviour (checked); prepare/review/lock paths are untouched.

**Files:** `backend/src/modules/payroll/payroll-run.service.ts`

## 6. Login/signup re-display previous user's credentials — FIXED (app side) with an honest limit

**Investigation:** the app stores **no** email or password anywhere — `AdminLoginScreen` keeps them only in component state (initialised empty); the only `localStorage` keys in web-admin are theme and language; the stored admin session holds tokens/user, never the password. The re-display was the **browser's autofill**: the email input declared `autoComplete="email"` and the login password `autoComplete="current-password"`, inviting Chrome to refill the last saved credentials after sign-out.

**Mitigation applied** (`web-admin/src/components/AdminLoginScreen.tsx`): `autoComplete="off"` on the form and on the email input; login-mode password switched to `autoComplete="off"`; register-mode password keeps `autoComplete="new-password"` (already correct).
**Honest limit:** browsers ultimately own autofill and some Chrome configurations may still offer saved credentials in a dropdown — the app cannot fully override the browser, and it never persists the credentials itself.

**Files:** `web-admin/src/components/AdminLoginScreen.tsx`

## 7. Cosmetic / small items

- **7a. "150meters" — FIXED.** `web-admin/src/components/BranchesView.tsx` branch card rendered `{value} {unit}` as separate JSX expressions, which collapses to "150meters" in extraction/rendering. Now a single template string: `` `${b.geofenceRadiusMeters} ${isArabic ? 'متر' : 'meters'}` `` — the space is guaranteed.
- **7b. Employees table overflow — NO CHANGE NEEDED (verified).** `EmployeesView.tsx` already carries the standard pattern: the desktop table sits in an `overflow-x-auto` wrapper with `min-w-[960px]` on the table (same as the members/audit tables fixed earlier). The journey observation was the expected horizontal scroll inside that wrapper at narrow viewport widths, not missing CSS.
- **7c. Leave Approvals dead end — FIXED.** Added a one-line info `StateNotice` under the Leave Approvals header (EN + AR): "Employees request leave from the Shiftly mobile app — this page is only for reviewing and approving requests." (In `LeavesView.tsx`, delivered with item 3.)
- **7d. Employment Change confirmation — FIXED.** `web-admin/src/components/EmploymentChangeDrawer.tsx` is now two-step: the first submit validates as before, then swaps the form for a **review summary** — change type, each changed field as *current → new* (branch/manager names resolved, salary amounts formatted), effective date, and reason — with **Back** and **Confirm change** actions. Only Confirm calls `applyEmploymentChange`. No backend change, no approval workflow (deliberately out of scope).
- **7e. Self-signup owner phantom salary — FIXED.** Root cause: Prisma schema defaults on `User` (`basicSalarySar @default(10000)`, housing `2500`, transport `1000`) — `AuthService.register()` never set salary fields, so every self-signup owner silently inherited 10,000 + 3,500. Fix is scoped to the register path only: `register()`'s `tx.user.create` now passes explicit `basicSalarySar: 0, housingAllowanceSar: 0, transportAllowanceSar: 0`. The schema defaults themselves were **not** changed (they are shared), and the platform-wizard and employee-create paths are untouched. Real figures can be set later via Employment Change.
- **7f. Employee ID schemes — NOT UNIFIED (constraint, reported per brief).** There is no sequential generator to reuse: the employee-create path does not generate IDs at all — the admin types the ID into the form (validated for uniqueness in `employees.service.ts`), and the "EMP-006"-style values in the demo data were hand/seed assigned. Both automatic paths that do generate — `register()` (`EMP-` + 3 random hex bytes) and the platform wizard in `workspace-lifecycle.service.ts` (same scheme, 3–4 bytes) — already share the random scheme. A per-workspace sequential scheme would need a counter that doesn't exist, and `User.employeeId` is globally unique, so workspace-local sequences would collide across tenants. Forcing this was judged worse than reporting it; a future fix would be a platform-wide sequence/counter table (schema change — out of scope here).

**Files:** `web-admin/src/components/BranchesView.tsx`, `web-admin/src/components/EmploymentChangeDrawer.tsx`, `backend/src/modules/auth/auth.service.ts` (7e)

---

## Deployment note (not code)

`EMAIL_WEBHOOK_URL` configuration is a **deployment task**: production email transport must be configured in the environment for welcome emails to actually send. No code fix was attempted for welcome-email delivery itself — item 1 only ensures the resulting internal error text no longer reaches client users and that the queue data is tenant-scoped.

## Changed files (13)

Backend: `backend/src/modules/queue/queue.controller.ts`, `backend/src/modules/queue/outbox-queue.service.ts`, `backend/src/modules/auth/auth.service.ts`, `backend/src/app.controller.ts`, `backend/src/main.ts`, `backend/src/modules/payroll/payroll-run.service.ts`
Web-admin: `web-admin/src/components/payroll/PayrollToolsSection.tsx`, `web-admin/src/components/EmployeeFormDrawer.tsx`, `web-admin/src/components/LeavesView.tsx`, `web-admin/src/components/Header.tsx`, `web-admin/src/components/AdminLoginScreen.tsx`, `web-admin/src/components/BranchesView.tsx`, `web-admin/src/components/EmploymentChangeDrawer.tsx`

## Commit command (do NOT run yet — Talha runs after `verify:all`)

```bash
cd /Users/talhajutt/Desktop/Mac-HR && git add \
  backend/src/modules/queue/queue.controller.ts \
  backend/src/modules/queue/outbox-queue.service.ts \
  backend/src/modules/auth/auth.service.ts \
  backend/src/app.controller.ts \
  backend/src/main.ts \
  backend/src/modules/payroll/payroll-run.service.ts \
  web-admin/src/components/payroll/PayrollToolsSection.tsx \
  web-admin/src/components/EmployeeFormDrawer.tsx \
  web-admin/src/components/LeavesView.tsx \
  web-admin/src/components/Header.tsx \
  web-admin/src/components/AdminLoginScreen.tsx \
  web-admin/src/components/BranchesView.tsx \
  web-admin/src/components/EmploymentChangeDrawer.tsx \
  docs/qa/journey-fixes-report.md \
  && git commit -m "fix: journey-test loopholes — queue tenant scoping, employee form validation, leave policy banner, dashboard payroll figure, branding and UX minors"
```
