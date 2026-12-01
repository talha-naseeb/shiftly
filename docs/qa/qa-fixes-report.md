# QA Fixes Report — Web-Admin Sweep Minors (1 Dec 2026)

Six items from the full web-admin QA sweep. All changes are in the Mac
working tree only — nothing committed or pushed. Every edited region was
read back on the Mac after editing, and every changed file passed a
TypeScript syntax check on the VM (transpileModule, zero diagnostics).
A full typecheck/build is still for Talha's `npm run verify:all`.

---

## Item 1 — Dashboard chart inconsistency — FIXED

**Root cause.** The weekly attendance chart in `OverviewView.tsx` fabricated
every data point from headcount percentages: `total` was floored at 5
(`Math.max(employees.length, 5)`), "Today" verified was
`Math.max(checkedIn, Math.round(total * 0.78))` → 4 with 2 employees and zero
punches, "Remote" was the count of remote-*eligible* employees, and Sun–Thu
were fixed percentages (0.88/0.92/0.86/…). The caption even admitted it:
"Prior days: baseline projection · Today: live". The KPI cards on the same
page used the real punch list — hence the contradiction (Verified: 4 /
Remote: 1 vs. 0% attendance, empty stream).

**Fix.** The chart is now computed entirely from real punches returned by the
existing `GET /attendance/all` endpoint (no new endpoint; the endpoint
already supported `?from=&to=` filtering on `dateIso` and `workMode` was
already on every record — the web client just never mapped them):

- `web-admin/src/data/mockAdminData.ts` — `LivePunchLog` gains optional
  `dateIso` and `workMode` fields.
- `web-admin/src/api/client.ts` — `RawAttendance` declares `dateIso` /
  `workMode`; `mapAttendance` maps them; new exported `toLocalIsoDate()`
  helper; new `fetchAdminAttendanceTrend(days = 7)` fetching the last 7 days
  via `/attendance/all?limit=1000&from=…&to=…`.
- `web-admin/src/App.tsx` — new `attendanceTrend` state slice, loaded with
  the other overview data (cached per session like `attendance`), passed to
  `OverviewView`.
- `web-admin/src/components/OverviewView.tsx` — the fabricated `weeklyTrend`
  is replaced by real grouping: prior 6 days grouped from the trend fetch by
  `dateIso`; **today's point summarises the exact same `attendance` array the
  KPI cards and live stream use** (one source of truth). Per day: Verified =
  unique employees with a VERIFIED on-site CHECK_IN, Remote = unique
  employees with a REMOTE CHECK_IN, Flags = non-VERIFIED punches (same
  formula as the card's flagged count). Day labels are the real weekdays of
  the last 7 calendar days. The caption now reads "Last 7 days · live
  attendance records". With zero punches the chart reads 0/0 — agreeing with
  the cards.

## Item 2 — Employees: no profile view — FIXED

**Root cause.** The employees table rows had no click behaviour and no
read-only view existed; the only way to see a full profile was the Edit
dialog.

**Fix** (`web-admin/src/components/EmployeesView.tsx` only; no API change, no
new file/route):

- New `'profile'` drawer kind. Clicking a desktop table row (or the new Eye
  action button) opens a read-only profile drawer built on the shared
  `DrawerShell` — the same shell the create/edit drawers use.
- The drawer shows everything the existing employees payload already carries:
  role/status/remote badges, work details (employee ID, email, phone, job
  title, department, branch, reporting manager), identity (Saudi/non-Saudi,
  National ID or Iqama number), and salary (basic, housing, transport, GOSI
  employee deduction, GOSI employer contribution, net).
- The footer has an **Edit profile** button that swaps straight into the
  existing edit drawer. The row's action buttons live in a
  stop-propagation cell so they keep working exactly as before.

## Item 3 — SSO "Tenant ID" field contains an email — NOT A BUG (bad data)

**Investigation.** Traced the field end to end; every link binds `tenantId`
to its own field:

- `WorkspaceSsoPanel.tsx` — the Tenant ID input is `value={ssoTenantId}` /
  `onChange={setSsoTenantId}`.
- `WorkspacesView.tsx` — loads `connection.tenantId` into that state; saves
  `tenantId: ssoTenantId.trim()`.
- `workspacesApi.ts` — `tenantId` declared on the response type and passed
  through in the upsert payload.
- Backend `UpsertSsoConnectionDto.tenantId?: string` →
  `WorkspaceSsoService` reads/writes the dedicated `tenantId` column on the
  `SsoConnection` model.

**Verdict.** The code is correct; the value stored in the database
(`admin@shiftly.app`) is simply wrong data — it was typed or seeded into the
Tenant ID field at some point. **No code change made.** Talha can fix it in
the UI: Workspaces & SSO → SSO & Group Mapping → replace/clear the Tenant ID
field → Save.

## Item 4 — Table horizontal overflow — FIXED

**Root cause.** Both tables already sat in `overflow-x-auto` wrappers, but
the `<table>` elements were `w-full` with **no minimum width**, so columns
compressed and `whitespace-nowrap` content was cut off at the card edge
instead of the wrapper scrolling. The codebase's working pattern
(EmployeesView) pairs the wrapper with a `min-w-*` on the table.

**Fix** (same pattern, no redesign):

- `web-admin/src/components/workspaces/WorkspaceMembersPanel.tsx` — members
  table gains `min-w-[860px]`.
- `web-admin/src/components/AuditLogsView.tsx` — audit table gains
  `min-w-[920px]`; the HTTP request-log table in the same view had the
  identical defect and gains `min-w-[820px]`.

## Item 5 — Performance create-cycle form leftover "F" — NOT A BUG in code (hardened)

**Investigation.** The create-cycle form is a controlled inline form
(`value={cycleName}` etc.) and `handleCreateCycle` already resets all three
fields (`setCycleName('')`, `setPeriodStart('')`, `setPeriodEnd('')`) on
success; `PerformanceView` also unmounts on tab switch, which clears the
state entirely. There is no storage persistence and no code path that
re-opens the form with leftover state. The "F" the sweep observed matches
the field's **placeholder text** ("FY2026 Annual Review") — i.e. an empty
field showing its placeholder — most likely misread during the automated
sweep.

**Change made (defensive only).** `autoComplete="off"` added to the three
create-cycle inputs in `web-admin/src/components/PerformanceView.tsx`, so a
browser can never repopulate the form via autofill/form-restoration either.
The form now opens empty by construction, by reset-on-success, and by
browser behaviour.

## Item 6 — Sidebar collapse: logo broken + toggle relocated — FIXED

**Root cause.** In the collapsed rail (`w-20` = 80px), the brand header tried
to fit the logo badge (32px) **and** the collapse toggle button (32px) side
by side with `px-4` padding and a gap — 32 + 8 + 32 + 32 = 104px of content
in an 80px rail — so the logo was squeezed/clipped and spilled sideways.

**Fix** (`web-admin/src/components/Sidebar.tsx`, per Talha's chosen design;
the existing `ShiftlyLogo` component is reused unchanged):

- The header is now logo-only: a fixed-height (`h-14`), centred,
  `overflow-hidden` slot. **Expanded** → full lockup (Kinetic Ribbons badge +
  "Shiftly" wordmark). **Collapsed** → badge only (`showWordmark={false}`),
  centred in the rail, nothing else competing for the width — no overflow.
  (The mobile drawer keeps its header close ✕ button; it never collapses.)
- The collapse/expand toggle moved out of the header to a **full-width row
  at the very bottom of the sidebar**, below the sign-out footer, with its
  own top divider — visible and clickable in both states (icon + "Collapse"
  label when expanded, centred icon when collapsed, same aria-labels/titles
  as before). Nav behaviour, tooltips and badges are unchanged.

---

## Files changed (9)

| File | Change |
|---|---|
| `web-admin/src/data/mockAdminData.ts` | `LivePunchLog` gains optional `dateIso` / `workMode` |
| `web-admin/src/api/client.ts` | Map `dateIso`/`workMode`; add `toLocalIsoDate()` + `fetchAdminAttendanceTrend()` |
| `web-admin/src/App.tsx` | Load + cache `attendanceTrend` slice; pass to `OverviewView` |
| `web-admin/src/components/OverviewView.tsx` | Weekly chart computed from real punches; honest caption |
| `web-admin/src/components/EmployeesView.tsx` | Row click + Eye action open read-only profile drawer (`DrawerShell`), Edit button inside |
| `web-admin/src/components/Sidebar.tsx` | Logo-only header (centred badge when collapsed); collapse toggle moved to full-width bottom row |
| `web-admin/src/components/PerformanceView.tsx` | `autoComplete="off"` on the three create-cycle inputs |
| `web-admin/src/components/AuditLogsView.tsx` | `min-w-[920px]` audit table, `min-w-[820px]` HTTP-log table |
| `web-admin/src/components/workspaces/WorkspaceMembersPanel.tsx` | `min-w-[860px]` members table |

No backend files changed. No files changed for Item 3 (data-only).

## Verification

- Every edit read back on the Mac (region reads) — all present and correct.
- All 9 changed files pass a TypeScript syntax check (VM, transpileModule):
  zero diagnostics. No derived variable in `OverviewView` became unused.
- **Not** verified here: full project typecheck/build and visual behaviour —
  that is Talha's `npm run verify:all` plus a quick browser pass (dashboard
  chart at 0 punches, sidebar collapse/expand, employees profile drawer).

## Commit (run AFTER the Phase G commits, before the push)

```bash
cd /Users/talhajutt/Desktop/Mac-HR
git add web-admin/src/data/mockAdminData.ts web-admin/src/api/client.ts web-admin/src/App.tsx web-admin/src/components/OverviewView.tsx web-admin/src/components/EmployeesView.tsx web-admin/src/components/Sidebar.tsx web-admin/src/components/PerformanceView.tsx web-admin/src/components/AuditLogsView.tsx web-admin/src/components/workspaces/WorkspaceMembersPanel.tsx docs/qa/qa-fixes-report.md
git commit -m "fix(web-admin): QA sweep minors — dashboard chart source, employee profile view, table overflow, performance form reset, sidebar collapse logo/toggle"
```
