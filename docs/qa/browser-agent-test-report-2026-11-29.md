# Phase A — Browser-Agent Test Run (local only)

- **Run date:** 2026-11-29 (02:45–03:00 local / 2026-11-28T22:45–22:56Z)
- **Target:** `http://localhost:3001` (Vite dev) → API `http://localhost:4000` → local Postgres `shiftly`
- **Not touched:** production Neon, deployed Render URL, `dist` build
- **Result:** 30 PASS · 1 FAIL-equivalent (silent validation, see F1) · 4 NOT RUN · 9 findings — **updated 2026-11-29 ~04:02 PKT: Section F completed separately by Talha → PASS (see §F). Current tally: 31 PASS · 3 NOT RUN (Section D pair, verified by the stronger 403 route) · 1 FAIL-equivalent (F1).**
- **Rule followed:** report only, no code fixes applied.

## Fixtures created (safe to keep in local dev)

| Tenant | Workspace | Users |
| --- | --- | --- |
| A | `Shiftly` / `shiftly` (BUSINESS) | `admin@shiftly.app` SHF-001 (pre-existing), **TA-101** `tenant.a.emp@shiftly.test` (new) |
| B | `Test Company B` / `test-company-b` (BUSINESS) | `tenant.b.owner@shiftly.test` EMP-6DE8DC (new), **TB-101** `tenant.b.emp@shiftly.test` (new) |

Markers written into Tenant B so the isolation tests are non-vacuous: branch `TENANTB-MARKER Branch` (code `TBMARK`), leave `ba7b2499…` ("TENANTB-MARKER leave").
Markers written into Tenant A: branch `MARKER-A Branch` (`A-MARK`), leave `d8d27c8d…` ("MARKER-A leave"), employee edit `TA-101 → Senior Clerk`, payroll run `c56d1d83…` (2026-11, PREPARED, 2 employees, 6,317.5 SAR).

## Setup

| # | Task | Result | Evidence |
| --- | --- | --- | --- |
| S1 | Register Tenant B + employee | PASS | Register flow → `/test-company-b/dashboard`; TB-101 created, temp password shown once |
| S2 | Add Tenant A employee | PASS | TA-101 created from `/shiftly/employees` → Onboard employee |

## A. Login & session

| # | Task | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Admin login lands in panel | PASS | → `/shiftly/dashboard`, 0 console errors. Note: lands on the last workspace dashboard, not the platform view; platform is one nav click away (`Platform Tenants`) |
| 2 | Wrong password | PASS | Inline `role=alert`: "Invalid email or password." — `POST /api/auth/admin/login` 401, no Prisma/host/stack text |
| 3 | Non-existent email | PASS | Identical message, 401 |
| 4 | Refresh while logged in | PASS | Reload on `/shiftly/leaves` kept session + tenant data |
| 5 | Logout + direct protected URL | PASS | Sign out → `/workspace/login`; unauthenticated `/shiftly/employees` redirects to login |

## B. Tenant isolation (core)

| # | Task | Result | Evidence |
| --- | --- | --- | --- |
| 6 | Tenant A list shows only A | PASS | Rows: SHF-001, TA-101 only. Searches `Tenant B`, `tenant.b.emp@shiftly.test`, `Nadia`, `EMP-6DE8DC`, `TB-101` → empty state; `Tenant A` → TA-101 |
| 7 | Tenant A reaches Tenant B record | PASS | `GET /api/employees/{TB-101 uuid}` 404, `{EMP-6DE8DC uuid}` 404; control `{TA-101 uuid}` 200. Also 404: `/changes`, `/pending-approvals`, `/checklist`, `/api/documents/user/{TB}`, `/api/payroll/eosb/{TB}`. `POST /api/leaves/{TB id}/decision` → 404 |
| 8 | Reverse as Tenant B | PASS | Rows: EMP-6DE8DC, TB-101 only; searches `Tenant A`, `TA-101`, `Shiftly Admin`, `SHF-001`, `admin@shiftly.app` → empty |
| 9 | Directory per workspace | PASS (API) | `/api/directory` returns only own-tenant staff in both directions. No Directory page in web-admin (mobile-only view) |
| 10 | Audit logs per workspace | PASS | Tenant A logs contain only A events; `leakTB=false` for `TENANTB-MARKER/TBMARK/ba7b2499/Nadia`. Tenant B logs `leakTA=false` after A-side writes |
| 11 | Documents per workspace | PASS (weak list) | `/api/documents/admin` `[]` in both tenants (no documents exist) → list check is vacuous; cross-tenant `/api/documents/user/{other}` 404 both ways is the real evidence |
| 12 | Leaves / claims / attendance per workspace | PASS | As Tenant A: `branches`, `leaves/admin`, `leaves/pending` all `[]` with `leakTB=false` while Tenant B holds a branch + leave. As Tenant B: only its own branch/leave, `leakTA=false`. `claims/admin` `[]`, `attendance/team` `[]` both sides |
| + | Platform guard | PASS | Tenant B owner on `/platform` → "Platform operator privileges are required to access tenant management." (no data). `/platform` as platform admin shows both tenants (2 total, 4 seats) — the only place both appear |

## C. Module smoke (Tenant A)

| View | Result | Evidence |
| --- | --- | --- |
| Overview | PASS | Real counts (2 staff, 1 pending leave, 6,317.5 SAR), 0 console errors |
| Employees add | PASS | TA-101 appears in list |
| Employees edit | PASS | Job title Clerk → Senior Clerk; row + `GET /api/employees/{id}` both show new value |
| Employees deactivate → cancel | PASS | Dialog (reason required, "sessions revoked") → Cancel; status stays Active |
| Branches | PASS | `MARKER-A Branch` created and rendered |
| Attendance | PASS (partial) | Radar + Exceptions/Remote Requests/Shifts tabs all render; **no date-navigation control exists in this view** |
| Leaves | PASS | `MARKER-A leave` row renders with stage, dates, reason, Approve/Reject inline (no separate detail pane) |
| Payroll | PASS | Loads; country select SA→AE re-renders; "1. Prepare Run" opens the PREPARED pipeline; run persisted with correct tenant data |
| Claims | PASS | "Claims & Vault" section loads, list empty |
| Platform / Workspaces | PASS | `/platform` lists both tenants; `/test-company-b/workspaces` shows only its own ("Business Starter · 2/10 seats") |
| Copilot | PASS (with finding F4) | Modal opens; chip "Pending approvals" answers with live data ("1 pending … Leave Requests 1") |

## D. Role / permission negatives

| # | Task | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Employee login hides admin nav | **NOT RUN (unreachable)** | `canAccessWebAdmin` is only true for HR_ADMIN/SUPER_ADMIN (`employees.service.ts:397`), so no EMPLOYEE/MANAGER can enter the console. Actual behaviour is stronger: `POST /api/auth/admin/login` → 403 with inline "This account is not authorized to access the MacqHR administration console." and `failedLoginAttempts` stayed 0 |
| 2 | Employee pastes admin URL | BLOCKED by 1 | Never reaches an authenticated state, so the URL guard could not be exercised as an employee |

## E. Language & theme

| Task | Result | Evidence |
| --- | --- | --- |
| Arabic / RTL | PASS | `dir=rtl`, `lang=ar`; headings translated on Overview/Employees/Leaves; 0 horizontal overflow, no off-viewport elements |
| Back to English | PASS | `dir=ltr`, `lang=en` |
| Dark mode | PASS | `html.dark`, body `#090d10` on text `#f8fafc`, cards `#11161b`; Overview/Employees/Login all readable, no invisible elements; persists across navigation |
| Back to light | PASS | body `#f8fafc` |

## F. Backend-down error handling — PASS (completed 2026-11-29 ~04:02 PKT, run by Talha)

Talha stopped the backend (`:4000`), went to the web-admin login, and attempted to sign in. The UI showed the friendly service-unavailable message ("the service is totally unavailable, please try again later" — Talha's spoken paraphrase of the toast) with **no raw Prisma/database/stack text**. This proves the 2026-11-28 raw-error fix end-to-end under a real outage: backend filter returns the friendly 503, the web-admin shows it as a toast. (Exact on-screen wording not captured verbatim; message identity confirmed by Talha.)

## Findings

1. **F1 — silent validation failure (highest value).** Branch form: with "Branch Name (Arabic)" empty, "Save Branch Geofence" issues **no request at all** — dialog stays open, no inline error, no toast. Looks like the app froze. → **FIXED** (see "Fixes applied after the run").
2. **F2 — global toasts not adopted on most mutation paths.** `EmployeesView.tsx` has 1 toast call (reset-password failure); `BranchesView.tsx`, `AttendanceView.tsx`, `AuditLogsView.tsx`, `OverviewView.tsx` have 0. Employee create/edit and branch create succeed silently. → **PARTIALLY FIXED** (employee + branch mutations; attendance/audit/overview still 0).
3. **F3 — filter bar clipping at 1440px.** Selects render as "All depa", "All branc", "Employe", "Ascendi", "25 /pag"; the ACTIONS column is cut off behind an inner horizontal scrollbar.
4. **F4 — Copilot free text falls back to HELP.** "How many active employees are in this workspace?" → `intent: HELP` with the canned hint; only the suggested chips return data.
5. **F5 — workspace slug in the URL is cosmetic.** As Tenant B, `/shiftly/employees` rendered Tenant B data (correct, token-scoped) while the address bar claimed Tenant A. Not a leak, but it makes manual isolation QA misleading.
6. **F6 — name split bug in the edit dialog.** `fullName` split on the first space: "Tenant A Employee" → first `Tenant`, last `A Employee`.
7. **F7 — password field appeared pre-filled on the login screen after sign-out** (browser autofill is the likely cause; not confirmed).
8. **F8 — DTO whitelist works.** `GET /api/audit-logs?limit=100` → 400 "property limit should not exist"; `POST /api/branches` with `radiusMeters` → 400.
9. **F9 — console a11y issue.** "A form field element should have an id or name attribute" (7 instances), from the search inputs.

## Fixes applied after the run (2026-11-29)

- **F1 root cause:** the branch form relied on native `required`, so the browser cancelled `submit` before `handleSave` ran — only a transient native bubble appeared. The dialog now sets `noValidate` and validates through `web-admin/src/services/branchForm.ts`, rendering a localized inline message.
  Live evidence: English `Branch name (Arabic) is required.`, Arabic `اسم الفرع بالعربية مطلوب.`, dialog stays open, save not called.
- **F2 (employee + branch paths):** success/error toasts wired in `BranchesView.tsx` (create/update/delete), `EmployeeFormDrawer.tsx` (create/edit), `DeactivateEmployeeDialog.tsx`, `EmploymentChangeDrawer.tsx`. Inline API-error `StateNotice`s were replaced by `toast.error`.
  Live evidence: `Branch created.`, `Branch deleted.`, `Employee profile updated.`, `Employee deactivated.`, `Employee reactivated.`
- **Tests:** `web-admin/src/__tests__/branchForm.test.ts` (6 cases — validator bounds, Arabic localisation, plus a DOM test asserting `form.noValidate === true`). `npx vitest run` → 11 files / 59 tests green; `npx tsc --noEmit` clean; `npm run build` clean.
- **Still open from F2:** `AttendanceView.tsx`, `AuditLogsView.tsx`, `OverviewView.tsx` have no toast calls.
- **Fixture note:** recreating the branch marker during verification replaced the original `MARKER-A Branch` row (new id, same `A-MARK` / Riyadh / 24.7136, 46.6753 / 150 m). TA-101 is back to Active with the `Senior Clerk` title.

## Not checked / shortcuts

- Only the web-admin surface: mobile app, claims and documents with real records, and the ISO-09 dual-session automated E2E remain untested.
- No full-session 5xx sweep; statuses were read per step (401/403/404/400 seen only where intended).
- Section D could not be exercised as written; the 403 path was verified instead.

---

## Muse triage (2026-11-29, added on receipt — not part of the agent's report)

- **Phase A verdict: isolation PASSED in the browser, both directions.** Section B all PASS with non-vacuous markers; platform guard PASS; login error hygiene PASS (no raw errors); AR/RTL + dark mode PASS.
- **Blocking for Gate GA:** nothing in the findings. Section F completed 2026-11-29 ~04:02 PKT → PASS (friendly toast, no raw error). Remaining GA items: `npm run verify:all`, gate sign-off, push.
- **F1** was the only FAIL-equivalent: silent branch-form validation. **Fixed 2026-11-29** (see "Fixes applied after the run"); it never affected isolation.
- **F2–F9:** polish backlog (Phase D surface work): toast adoption on mutations, filter-bar clipping at 1440px, Copilot free-text intent, cosmetic URL slug (F5 — data is token-scoped, not a leak), name-split bug, autofill note, a11y ids. F8 is a positive (DTO whitelist working).
- **Section D:** NOT RUN as written because behaviour is stronger than designed — employees get 403 at admin login (`canAccessWebAdmin` HR_ADMIN/SUPER_ADMIN only). Accepted as verified-by-another-route.
- **Still untested:** mobile app surface, claims/documents with real records, automated dual-session E2E (ISO-09), full 5xx sweep.
