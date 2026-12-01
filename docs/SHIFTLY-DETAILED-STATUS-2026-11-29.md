# Shiftly / MacqHR — Detailed Status Document

**Date:** 29 November 2026 (status as of ~04:15 PKT)
**Prepared for:** Talha Naseeb (owner / approver)
**Project location:** `/Users/talhajutt/Desktop/Mac-HR` on Talha's Mac
**GitHub repo:** `talha-naseeb/mac-attendance` · **Working branch:** `development` (not main)
**One-line status:** The product core (Phases 1–15) is built. We are in **Phase A (Truth, Gates & Tenant Isolation)** of the new roadmap — the tenant-isolation fix is done, proven in the browser, running on a fresh local database, and **`npm run verify:all` passed green on 29 Nov 2026 (confirmed by Talha)**. What remains for Phase A is only Talha's gate sign-off and the one-commit push to `development`.

---

## 1. What Shiftly is

Shiftly (package names `shiftly-mobile` / `shiftly-backend`; product name in the codebase: **MacqHR**) is an Employee Self-Service & HR Management platform built for Macquires, now evolving into a multi-tenant B2B SaaS HR product for client companies (the ZenHR model).

**Stack**
- **Mobile app:** Expo / React Native (root of the repo)
- **Backend:** NestJS + Prisma + PostgreSQL (`backend/`)
- **Web admin:** Vite + React (`web-admin/`)
- **Databases:** Neon PostgreSQL (production, `ep-falling-hill…`, eu-central-1) and a local PostgreSQL on the Mac (see §5)

**Modules already in the product:** workspaces (multi-tenancy), employees, branches, attendance (days, exceptions, shifts, remote requests), leaves, payroll (runs, payslips, WPS exports), claims/reimbursements, document vault, notifications, integrations outbox, audit logs, platform super-admin control plane, AI copilot.

**Surfaces (target architecture, decided 27 Nov): 2 + 1**
1. One unified **client web panel** for all client companies — Employee / Manager / HR Admin see role-based views in the same panel.
2. One **mobile app** for all roles and all clients.
3. One thin, separate **Platform Super Admin Console** for the Shiftly owner only.
Plus: one public marketing website for Shiftly (Phase D). All clients share the same panel and app; data is separated by Workspace.

---

## 2. Where things stand overall (before this week's work)

| Area | State |
| --- | --- |
| Product Phases 1–13 | Implemented and approved through Gate G8 |
| Phase 14 — Platform Super Admin Control Plane | Implemented on `development`, automated-verified; **Gate G9 manual sign-off still pending (Talha)** |
| Phase 15 — ZenHR+ Enterprise & AI Copilot | Implemented on `development`, automated-verified; **Gate G10 manual sign-off still pending (Talha)** |
| Old Phase 16 | Was in progress; reframed as **Phase D** in the new PRD |
| Last full verification (14 Nov 2026) | 65 mobile tests; 158 backend unit tests (22 suites); 93 isolated-DB API tests (13 suites); 31 admin tests; `verify:all` green at that time |
| Known baseline problems | README and SPRINT_PLAN contradict each other and lag the code (tracker stopped 14 Nov, code changed 25–27 Nov); three failed Render deploys for shiftly-backend on 11 Nov 2026 never diagnosed; attendance anti-spoofing is client-asserted; no async queue; no observability; no Recruitment or Performance modules (the two biggest ZenHR gaps) |

---

## 3. Decisions locked (27–29 Nov 2026)

1. **Architecture = 2 + 1** (above). No separate admin app per client.
2. **Theme: Theme 2 — Emerald + Sand** for the admin/client panel (sand-white surfaces, emerald sidebar/accents, subtle gold). Dark mode to be derived from the same emerald palette in Phase D.
3. **Recruitment is deferred** — a later module, not in the current sequence.
4. **Client onboarding = ZenHR flow:** company books a demo → Talha creates the company's Workspace from the Super Admin Console → the company's HR Admin receives login, adds/imports employees → employees log in. No employee self-signup.
5. **Push style (supersedes grouped commits):** one commit, one push, to `development`, including everything (Phase A backend + mobile + web-admin + seed + PRD), once tested.
6. **Local-first workflow:** local development uses a **local database** (TablePlus, localhost). The development environment must not hit production Neon. Only after end-to-end local testing passes do changes go to production.
7. **Platform privacy rule (29 Nov):** as super admin, Talha creates a **business + its admin account (the client's email) only**. The client's own admin creates/manages their employees. The super admin should **not** see client employees' data or salaries. Design document produced (see §6.7); code change for the one onboarding gap is designed, not yet implemented.
8. **Safety rules now permanent:** never accept a Prisma schema **reset** (it wipes all data); never use `git push --no-verify`; the pre-push gate (verify:all + signed gate file for the exact commit SHA) is the only push path.

---

## 4. The new roadmap (PRD, written 27 Nov 2026)

Full document: `Mac-HR/docs/prd/PRD-next-phases.md` (copy: `~/workspace/shiftly-macqhr/PRD-next-phases.md`)

| Phase | Name | Status |
| --- | --- | --- |
| **A** | Truth, Gates & Tenant Isolation (P0) | **IN PROGRESS — closing stage (see §7)** |
| B | Attendance Integrity (device attestation: Play Integrity / App Attest) | Not started |
| C | Async Platform (BullMQ + Redis queue, notifications, integrations) | Not started |
| D | Surfaces 2+1 (unified client panel, extracted super-admin console, public website, Emerald + Sand theme) | Not started (old Phase 16 reframed into this) |
| E | Backend Hardening & Scale (split god services, payroll rules engine, observability, diagnose Render deploy failures) | Not started |
| F | Recruitment (ZenATS parity) | **DEFERRED by Talha** |
| G | Performance Management (goals/OKRs, review cycles, 360) | Not started |
| H | Production Readiness & Launch | Not started |

Order: A → B → C → D → E → G → H. A is the only phase that could start immediately; each later phase starts only after the previous gate is signed.

**Testing doctrine for every phase (from the PRD):** unit tests → API tests on an isolated DB → browser-agent end-to-end testing (EN/AR, light/dark, per role) → mobile verification → full `npm run verify:all` → Talha signs the gate file bound to the commit SHA → only then push.

---

## 5. Databases — current setup

| Database | Where | Used for | State |
| --- | --- | --- | --- |
| **Neon (production)** | `ep-falling-hill-b9ct1qo8…pooler.c-7.eu-central-1.aws.neon.tech` | Production only | Phase A migration applied; `prisma migrate status` = **up to date, 13 migrations** (verified 28 Nov). In `.env` it is now kept only as commented-out `DATABASE_URL_NEON` / `DATABASE_URL_NEON_UNPOOLED` lines (`NEON_BRANCH="production"`), for deliberate deploy use only. |
| **Local `shiftly`** | localhost:5432, user `shiftly_admin` | All local development | Fresh database created 28–29 Nov under Shiftly names (the older `macqhr_db`/`macqhr_user` were dropped at Talha's decision — local data only, Neon untouched). Proven 28 Nov: migrate status up to date (13 migrations, none pending), Prisma Client generated, seed created `admin@shiftly.app` (workspace `shiftly`), `nest build` clean. |
| **Local `macqhr_test`** | localhost | Automated API/e2e tests (used by `verify:all`) | Isolated test DB, separate from dev data. |

Setup/runbook: `Mac-HR/backend/LOCAL-DB-SETUP.txt`. Seeded local platform admin: `admin@shiftly.app` (password set via seed / `SHIFTLY_ADMIN_PASSWORD` in `.env`).

---

## 6. Work done 27–29 November 2026, in detail

### 6.1 Senior review vs ZenHR (27 Nov)
Backend reviewed as a senior architect against ZenHR. Conclusion: core is solid (NestJS, Prisma, multi-tenant workspaces, leave, attendance), but three critical gaps: (1) tenant isolation, (2) attendance can be spoofed because it is client-asserted, (3) no job queue for notifications/payroll. Plus: oversized services to split, stale docs, and the two missing modules (Recruitment, Performance). This review set the Phase A→H order.

### 6.2 Documents & diagrams produced
- **PRD — Next Phases** (§4 above), saved in the project and in the workspace.
- **ERD diagram** — from the actual Prisma schema (37 models; Workspace is the tenant root, User at the centre).
- **System architecture / user-flow diagram** — super admin vs client roles, shared panel + mobile, one API, one database.
- **README / SPRINT_PLAN update drafts** — paste-ready corrections to the stale trackers (drafts in `~/workspace/shiftly-macqhr/phase-a/`; applying them to the Mac originals is still pending Talha's word).
- **Platform Privacy Architecture design document + architecture diagram** (29 Nov, §6.7).
- **This status document.**

### 6.3 Phase A audit — tenant isolation (28 Nov, overnight)
Method: all 350 Prisma call sites across the 14 backend modules were extracted and checked for workspace scoping, then read in full context.
**Headline result: only 71 of 350 call sites (20%) carried a workspace filter — and 54 of those 71 were in the workspaces module itself. 10 of 19 service files never mentioned `workspaceId` at all.**
Root causes found:
- **RC-1:** authorization used the user's **global** role, not their membership role in the active workspace — an HR Admin of Company A was effectively HR Admin everywhere.
- **RC-2:** `workspaceId` columns existed but tenant modules never wrote them (rows created with `workspaceId = NULL`).
- **RC-3:** no tenant-context plumbing; where scoping existed it was optional and **failed open** (no workspace context ⇒ no filter).
- **RC-4:** several models were global by schema design (`CompanyHoliday`, `ReimbursementPolicy`, `IntegrationConfig`, …) — per-tenant behaviour impossible.
Worst finding (**F-01**): **Payroll was structurally single-tenant** — `PayrollRun.period` was globally unique and a run loaded every active user in the database. Other critical findings: employee admin list exposed all tenants' staff incl. iqama numbers and salaries; a SUPER_ADMIN could edit/deactivate/reset the password of another tenant's employee; directory, leaves, claims, documents, branches, attendance and audit logs had the same cross-tenant exposure.
Conclusion recorded at the time: **fine for Macquires-only use, but do not onboard a second client until the fix lands.**
Full report: `~/workspace/shiftly-macqhr/phase-a/tenant-isolation-audit.md`.

### 6.4 Phase A fix — applied to the Mac (28 Nov)
31 files changed, every file uploaded back and diffed (31/31 verified), all TypeScript syntax-checked:
- **Auth (root cause):** login/session now authorizes on the **workspace membership role**, not the global role.
- **All modules scoped, fail-closed:** attendance, leaves, claims, documents, branches, employees, directory, payroll, audit logs, notifications, copilot, integrations — admin/HR methods return **403 without a workspace context**; cross-tenant access by ID returns **404 with no data**.
- **Payroll fixed:** runs are per workspace — `@@unique([workspaceId, period])` replaces the global period unique; a run only loads that workspace's members.
- **Schema:** Branch name/code unique per workspace; `workspaceId` added to `CompanyHoliday`, `ReimbursementPolicy`, `IntegrationConfig`.
- **Indexing (both purposes Talha asked for):** workspace-scoping indexes **plus** fast user-data pulls — User by department, isActive+branch, isActive+department, reportsToId (manager/team views); compound indexes on LeaveRequest, Attendance, AuditLog, Claims, Documents. Already-covered indexes were skipped. One flag: name/email "contains" search will not speed up from normal indexes — a `pg_trgm` follow-up only if search ever feels slow.
- **Honest partials (not cross-tenant leaks):** integrations outbox is still platform-wide; 3 small self-service paths are listed in the fix report.
- **Test fixture fix (found by the build):** `backend/test/utils/fixtures.ts` `createBranch` used `branch.upsert({ where: { name } })`, invalid once Branch name became per-workspace unique — changed to findFirst (name + workspaceId: null) + create.
Working copies + commit plan: `~/workspace/shiftly-macqhr/phase-a-fix/`.

### 6.5 The migration incident — and how it was resolved (28 Nov)
- Migration `20261128140000_phase_a_tenant_isolation` was created for the fix and **was applied to the Neon database**.
- Its local folder was then deleted following a delete-and-recreate instruction. Prisma compared "applied in DB" vs "missing locally", reported **drift**, and offered to **reset the public schema (all data lost)**.
- Talha was told to answer **N** — no reset happened, no data was lost.
- The folder was **restored on the Mac** from the verified backup (`migration.sql`, 4,110 bytes, read-back verified, byte-identical).
- `backend/COMMANDS-TO-RUN.txt` was corrected to the safe sequence (`migrate status` → `generate` → `build`; no `migrate dev`, no folder deletion).
- Talha ran it: **migrate status = up to date (13 migrations), generate succeeded, build passed** (after the fixtures fix above).

### 6.6 Frontend + seed check before including them in the push (28 Nov)
All 63 uncommitted files checked (seed + 21 mobile + 41 web-admin, incl. the untracked `payroll/`, `ui/`, `workspaces/` folders): esbuild syntax **59/59 pass**, `app.json` valid, **no dangling imports**, CSS/HTML complete. The only literal API paths in the changed frontend (`/auth/discover`, `/auth/register`) both exist in the Phase A backend. **seed.ts is clean** — it never touches Branch/PayrollRun or the other per-workspace models; its upserts (user by email, workspace by slug, membership by workspaceId+userId) are all still valid. Verdict: **SAFE TO INCLUDE** in the one-commit push. Limitation: syntax/consistency only at that stage — full typecheck came later via `verify:all` (§6.9).
Report: `~/workspace/shiftly-macqhr/frontend-check/TEST-REPORT.md`.

### 6.7 Login raw-error fix + toast (28 Nov, applied locally, unpushed)
Problem Talha hit: the login page showed the **raw Prisma error** ("Can't reach database server at Neon pooler… auth.service.ts:699") instead of a toast.
Root causes: (a) the backend exception filter copied `exception.message` for non-HTTP exceptions, leaking internals; (b) the web-admin login screen rendered the API error message inline and had no toast.
Fixes (4 files, read-back verified + syntax pass):
- Backend filter: generic 500 for unexpected errors; friendly **503 `DATABASE_UNAVAILABLE`** for Prisma "can't reach database server" errors; the raw error is logged server-side only.
- `web-admin/src/api/client.ts`: 5xx / raw internal messages are sanitised to one friendly service-unavailable message.
- New shared `web-admin/src/components/ui/Toast.tsx` — floating auto-dismiss card (Talha's preferred loader/notification style).
- AdminLoginScreen: availability errors show as a **toast (EN/AR)**; credential errors stay inline.
**Proven end-to-end 29 Nov (§6.8, Section F):** Talha stopped the backend, hit the API from the frontend, and got exactly the friendly "service is temporarily unavailable, please try again later" toast — no raw error.

### 6.8 Browser-agent end-to-end test run (29 Nov, local only)
Run against `localhost:3001` (Vite) → API `localhost:4000` → local Postgres `shiftly`. Production Neon and the deployed URL were not touched. Two tenants were created with marker data so the isolation checks were non-vacuous (Tenant A `Shiftly`/`shiftly` with TA-101; Tenant B `Test Company B`/`test-company-b` with TB-101; markers `MARKER-A` / `TENANTB-MARKER`).
**Result: 31 PASS · 1 FAIL-equivalent · 3 NOT RUN (verified by a stronger route, see below) · 9 findings.**
- **Login & session — all PASS:** admin login lands in panel with 0 console errors; wrong password and non-existent email both show the identical clean inline "Invalid email or password." (401, no Prisma/host/stack text); refresh keeps session; logout + direct protected URL redirects to login. Talha's own manual login also works (initial 401s were a credential/DB mismatch, resolved).
- **Tenant isolation (core) — ALL PASS, both directions:** each tenant's lists/searches show only its own people; cross-tenant employee reads, changes, documents, payroll EOSB and leave decisions all return **404**; directory, audit logs, leaves, claims, attendance all scoped (`leakTB=false`, `leakTA=false`); the platform view is the **only** place both tenants appear. Platform guard PASS: a tenant owner opening `/platform` is refused with a clear message.
- **Module smoke (Tenant A) — all PASS:** overview with real counts, employees add/edit, deactivate dialog, branches, attendance tabs, leaves, **payroll run prepared and persisted with correct tenant data (2026-11, 2 employees, 6,317.5 SAR)**, claims, platform/workspaces views, copilot chips answering with live data.
- **Role negatives:** the written test was NOT RUN because behaviour is **stronger** than expected — employees/managers cannot enter the admin console at all (`canAccessWebAdmin` is HR_ADMIN/SUPER_ADMIN only; admin login returns 403 with a clear message).
- **Arabic/RTL and dark mode — PASS** both ways (no overflow, no invisible text, persists across navigation).
- **Section F (backend-down) — PASS** (run separately by Talha, §6.7).
**Findings (none block Phase A isolation):**
- **F1 (only FAIL-equivalent):** branch form with empty Arabic name fails **silently** — no request, no error, no toast; looks frozen. Toast/validation fixes touching `BranchesView.tsx` and `EmployeeFormDrawer.tsx` were saved on the Mac on 29 Nov and the web-admin typecheck is now clean (§6.9); a browser re-test of F1 is still to be done.
- **F2:** global toasts not yet adopted on most mutation paths (create/edit often succeed silently) — same family as F1; belongs to Phase D surface work.
- **F3:** filter-bar clipping at 1440px ("All depa…", actions column cut off). **F4:** Copilot free-text falls back to HELP (chips work). **F5:** workspace slug in the URL is cosmetic — data is token-scoped, not a leak, but it makes manual QA misleading. **F6:** name-split bug in the edit dialog ("Tenant A Employee" → first "Tenant", last "A Employee"). **F7:** password field appeared pre-filled after sign-out (likely browser autofill). **F8:** DTO whitelist works (positive finding). **F9:** accessibility — form fields missing id/name (7 instances).
**Still untested:** the mobile app surface; claims/documents with real records; the automated dual-session E2E suite.
Full report: `~/workspace/shiftly-macqhr/phase-a/BROWSER-AGENT-TEST-REPORT-2026-11-29.md` (also in `Mac-HR/docs/qa/`).

### 6.9 Push attempt, pre-push hook, and verify:all (28–29 Nov)
- Talha decided: **one commit, one push, to `development`**, including everything (§3.5). Commands prepared in `Mac-HR/PUSH-EVERYTHING.txt`. Git status was reviewed line-by-line: every Phase A file is covered; the mobile/web-admin changes are the pre-existing Phase 14–16 work going in the same push per his decision.
- **First push attempt was BLOCKED by the repo's own pre-push hook** — it died at line 18 with `npm: command not found` and reported "verify:all failed". **Nothing was pushed; the commit is still local.** Cause: hooks run with a minimal PATH that misses Homebrew, where npm lives (`/opt/homebrew/bin/npm`). **Fixed** by adding `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"` to `.git/hooks/pre-push` (verified by read-back).
- **Talha then put the push ON HOLD** (28 Nov ~18:00 PKT) until the database side was sorted — which led to the local-database workflow in §5. The hold is effectively satisfied now: local dev runs on the local DB, Neon is untouched by local work.
- **First full `verify:all` run (29 Nov ~04:08 PKT) failed** at the web-admin typecheck with 8 errors in `BranchesView.tsx` / `EmployeeFormDrawer.tsx` (missing `setDeleteError`, `setFormError`, `formError`, `StateNotice`; unused `toast`). Investigation showed those broken references **do not exist in the current files** — both files were saved (04:04 / 04:07 PKT) *while verify was running*, so verify compiled half-edited versions.
- **Web-admin `npm run typecheck` re-run by Talha (29 Nov ~04:10 PKT): CLEAN — zero errors.** The current files pass.
- **Clean full `npm run verify:all` re-run: PASSED — ended green on 29 Nov 2026** (run by Talha from the Mac-HR root, confirmed by him in chat). This run includes the backend e2e suites, so the automated tenant-isolation spec (§7) ran as part of it.
- **Second gate after verify:** the hook also requires a **signed APPROVED gate file** in `docs/qa/gates/` recording the exact commit SHA being pushed. Existing gates only go up to phase-13, so a block is expected even after a green verify — the flow is: prepare the gate file for that SHA → Talha signs → commit just that file → push again. `--no-verify` must not be used.
- Note: Muse's Mac link is files-only (no terminal), so terminal commands are run by Talha from copyable files prepared for him. Permanent terminal access would need macOS Remote Login (SSH) + Tailscale — offered, not yet set up.

### 6.10 Platform privacy architecture — design (29 Nov)
Talha's observation while testing: signed in as admin, he could create employees and see **total basic salaries of every employee** — wrong for a multi-client product. His proposed model (§3.7) was reviewed as a senior architect/PM, against ZenHR, **design only — no code changed**.
Verified in code: the platform layer is already clean — `GET/PATCH /platform/workspaces` returns only business name, owner {id, email, fullName}, plan, seats, status; `PlatformWorkspacesView` has no employee/salary fields; employee creation and salary reads are membership-scoped. **Why Talha saw everything:** the seed account `admin@shiftly.app` is both platform admin **and** OWNER member of the `shiftly` workspace — he was wearing his own business-admin hat, not the platform hat.
**The one real gap:** `POST /workspaces` creates a workspace and makes **the platform admin himself its OWNER member** — so onboarding a client that way gives Talha standing access to their data by design. The fix is in the onboarding step (create business + client admin account; platform admin gets **no membership**), designed in the document.
Design also covers: two planes that never mix; zero standing access; a time-boxed, client-approved, audited support-access window as the only exception; field-level encryption for the truly sensitive fields (iqama/national ID, IBAN, passport, salary) as a second wall — never a substitute for access control; full data-visibility matrix (platform admin / HR admin / manager / employee); and the sales angle — for Saudi/Gulf HR data, "even we cannot see your data" is a selling point.
Documents: `~/workspace/shiftly-macqhr/DESIGN-platform-privacy-architecture.md` + `architecture-diagram.html` (copies also on the Mac).

---

## 7. Current status snapshot — what is done, what is not

### Phase A checklist
| Item | Status |
| --- | --- |
| Tenant isolation audit (350 call sites) | ✅ Done 28 Nov |
| Isolation fix applied (31 files, verified) | ✅ Done 28 Nov |
| Indexing for workspace scoping + fast user-data pulls | ✅ Done 28 Nov |
| Migration created, applied (Neon), restored locally, in sync (13/13) | ✅ Done 28 Nov |
| Backend build on Neon config (`nest build`) | ✅ Passed 28 Nov |
| Frontend + seed inclusion check (63 files) | ✅ Done 28 Nov |
| Local database workflow (fresh `shiftly` DB, migrate + seed + build) | ✅ Proven 28 Nov |
| Login works locally (seeded admin) | ✅ Proven 29 Nov |
| Raw-error → friendly toast fix, incl. backend-down test (Section F) | ✅ Proven 29 Nov |
| Browser-agent isolation E2E (two tenants, both directions) | ✅ Passed 29 Nov (31 PASS) |
| README / SPRINT_PLAN corrections | 📝 Drafts ready — not yet applied to Mac originals |
| F1 silent branch-form validation | 🔶 Fix saved in the two files + typecheck clean; browser re-test still to do |
| Cross-tenant **automated** API leak suite run | ✅ Ran as part of the green `verify:all` (29 Nov) |
| `npm run verify:all` — clean full run | ✅ **PASSED, ended green 29 Nov 2026** (first run had failed on stale files; web-admin typecheck clean, then the full re-run passed) |
| Gates G9 (Phase 14) / G10 (Phase 15) sign-off | ✅ Signed by Talha 30 Nov (approved in chat) |
| Gate GA file signed for the push commit SHA | ✅ Done 30 Nov |
| One-commit push to `development` | ✅ Pushed 30 Nov — combined A+B+C+D push, origin/development at `5f104f5d` |
| Mobile surface E2E; claims/documents with real records | ⏳ Untested |

**In one sentence: Phase A is fully closed — engineering done, browser-proven, verify:all green, gates signed, and pushed on 30 Nov 2026.**

### Phases B–E checklist (added 30 Nov 2026)
| Phase | Status |
| --- | --- |
| B — Attendance attestation (device keys, HMAC-signed punches, replay protection, signed offline sync) | ✅ Done, verified, pushed (`5f104f5d`). Play Integrity/App Attest deliberately deferred |
| C — Async platform (durable Postgres outbox, workers, document-expiry alerts, outbox stats) | ✅ Done, verified (verify:all green 30 Nov), pushed (`5f104f5d`). BullMQ/Redis deliberately not adopted — Postgres outbox meets the requirements |
| D — Surfaces (platform onboarding without operator membership, outbox workspace scoping + migration, F2 toasts closed, Theme 2 tokens, marketing website EN+AR) | ✅ Done, verified, pushed (`5f104f5d`). Manual browser rows D-06…D-11 remain deferred checks before any production deploy |
| E — Backend hardening & scale (golden tests, god-service splits, rules engine, pagination, observability, Redis throttling, Render diagnosis) | 🔶 **Built 30 Nov, in the working tree — NOT yet verified or pushed.** Talha's run: `Mac-HR/PHASE-E-COMMANDS.txt`. Report: `docs/qa/phase-e-report.md`; draft gate `docs/qa/gates/phase-e.md` (PENDING) |

### Component status
| Component | Status |
| --- | --- |
| Backend (NestJS + Prisma) | Phases 1–15 built; Phase A isolation fix applied; builds clean locally |
| Web admin (Vite + React) | Working locally against the local DB; login + isolation + AR/RTL + dark mode browser-tested; typecheck clean (29 Nov) |
| Mobile app (Expo / RN) | Built through the earlier phases; **not** re-tested in this Phase A round |
| Platform Super Admin Console | Exists inside web-admin (`/platform`); extraction into its own build/deploy is planned (Phase E WS8 wrote the plan; extraction itself not started) |
| Public marketing website | ✅ Built in Phase D (static, EN + full Arabic RTL, Emerald + Sand); demo form is toast-only, stores nothing |
| Production (Neon + Render) | Neon schema current. Render 11 Nov failures **diagnosed in Phase E** (most likely: unset `sync:false` DB URLs; deep-check health path; free-plan build pressure; unpinned Node) — dashboard checklist in the Phase E report. render.yaml fixed repo-side: `DEVICE_KEY_ENCRYPTION_SECRET` declared (its absence would crash-loop the next deploy), Node pinned to 20, health check moved to liveness |

---

## 8. Known issues & risks (honest list)

1. ~~verify:all has not yet had a clean full run~~ — **resolved 29 Nov: verify:all ended green.** The remaining push blocker is purely procedural: the signed gate file for the exact commit SHA.
2. ~~**Onboarding ownership gap**~~ — **resolved in Phase D (30 Nov):** `POST /platform/workspaces` creates the business + client OWNER account with zero operator membership.
3. **Findings F1–F9** from the browser run (§6.8) — F1/F2 (silent UI / toast adoption) are the valuable ones; the rest are polish. None block isolation.
4. **Second client still blocked until Phase A closes:** the fix is in and browser-proven, but the gate discipline says no real client onboarding until GA is signed and pushed.
5. ~~**Attendance is still client-asserted**~~ — **resolved in Phase B (30 Nov):** device keys + per-punch HMAC verification + replay protection. Play Integrity/App Attest still deferred by design.
6. ~~**No async queue**~~ — **resolved in Phase C (30 Nov):** durable Postgres outbox with retry/dead-letter; producers off the request path.
7. ~~**God services**~~ — **split in Phase E (30 Nov, unverified until Talha's run):** payroll/workspaces/attendance are now facades over focused sub-services, guarded by payroll golden-file tests written first.
8. ~~**Render deploy failures (11 Nov)** undiagnosed~~ — **diagnosed in Phase E (30 Nov)** with repo-side fixes in render.yaml; the dashboard-side confirmation (DB env values, failure stage in the deploy logs) is still Talha's to check — see the Phase E report WS7 checklist. New Phase E risks: the Redis throttler Lua script has never run against a live Redis (no Redis provisioned; in-process storage is the default everywhere today), and Phase E as a whole awaits Talha's verify run.
9. **Duplicate reporting-line fields** (`User.managerId`/`reportsToId` vs `Membership.reportsToMembershipId`) were in the Phase A PRD scope; the PRD's pick (Membership as source of truth) still needs its migration/cleanup confirmed as a separate task.
10. **Name/email search speed:** "contains" searches won't benefit from the new indexes; `pg_trgm` only if it ever feels slow.
11. **Docs truth:** README/SPRINT_PLAN on the Mac still lag the code until the prepared drafts are applied.

---

## 9. Next plan

### Immediate — in order (updated 30 Nov 2026)
1. ~~Close Phase A (verify, gates, push)~~ — **DONE 30 Nov**: verify:all green, G9/G10/Phase B gates signed, combined A–D push landed at `5f104f5d`.
2. **Run Phase E:** `Mac-HR/PHASE-E-COMMANDS.txt` — install ioredis, targeted tests, full verify:all, 5 commits, push. Phase E is built and agent-verified (130 harness tests) but nothing counts until this run is green.
3. **Sign the Phase C, D and E gates** once their verify evidence exists (C/D evidence is the 30 Nov green run; E's is step 2).
4. **Render dashboard checklist** (Phase E report, WS7) — confirm `DATABASE_URL`/`DATABASE_URL_UNPOOLED` have values and identify the 11 Nov failure stage from the deploy logs, BEFORE the next production deploy.
5. **Deferred manual checks before any production deploy:** Phase D browser rows D-06…D-11; Phase E rows E-07/E-08/E-11 (health probes, Swagger auth, JSON logs against the running backend).
6. **Apply the README / SPRINT_PLAN drafts** to the Mac originals (Talha's word) — still outstanding from Phase A.

### Then the roadmap (PRD order)
- ~~**Phase B — Attendance Integrity**~~ ✅ Done 30 Nov (device attestation + signed offline sync; Play Integrity/App Attest deferred).
- ~~**Phase C — Async Platform**~~ ✅ Done 30 Nov (Postgres outbox instead of BullMQ/Redis — deliberate; expiry alerts; admin failed-jobs view + stats).
- ~~**Phase D — Surfaces 2+1**~~ ✅ Done 30 Nov (onboarding fix, outbox scoping, Theme 2, marketing website, F2 closed). Super Admin extraction + platform MFA carried into Phase E as WS8 — plan/design written there, implementation not started.
- ~~**Phase E — Hardening & Scale**~~ ✅ Done 1 Dec 2026 (verify:all ALL GREEN, gate signed, pushed — origin/development at `0be32a8e`). WS8 (Super Admin extraction + platform MFA) still not started, deliberate.
- **Phase G — Performance Management** 🔶 Built 1 Dec 2026 (agent-side VM harness: 24/24 unit tests against the real service code) — **awaiting Talha's verify + push** via `Mac-HR/PHASE-G-COMMANDS.txt`. Built: schema (4 models — PerformanceCycle/Goal/Evaluation/Feedback — + hand-written migration `20261201120000_phase_g_performance`), backend module (cycles state machine DRAFT → SELF_REVIEW → MANAGER_REVIEW → CALIBRATION → RELEASED → CLOSED, participant snapshot, release-gated per-viewer visibility — employees see manager/final results only after RELEASED, peers get 404, cross-tenant 404 — calibration audit-trailed, 360 feedback visible to HR + subject's manager only, outbox notifications on stage changes), 24 unit tests + e2e spec GG-01…GG-07, web-admin Performance view (cycles, stage advance, calibration screen, goals), mobile employee Performance screen (my goals, self-review, released results, my 360 requests). Draft gate `docs/qa/gates/phase-g.md` (Decision PENDING; GG-01…GG-07 AWAITING VERIFY, GG-08/GG-09 NOT RUN). NOT yet verified anywhere: prisma generate/migrate (the agent VM cannot reach the Prisma engines CDN), the Mac-side test/verify run, and the manual browser/mobile flow.
- **Phase H — Launch:** security pass + secrets rotation, backup/restore drill, first real client onboarding, store submissions, production deploy with smoke suite.
- **Phase F — Recruitment:** deferred — only after A–E (and G, if prioritised).

---

## 10. Document & evidence index

| Document | Location |
| --- | --- |
| This status document | `~/workspace/shiftly-macqhr/SHIFTLY-DETAILED-STATUS-2026-11-29.md` (+ copy in `Mac-HR/docs/`) |
| PRD — Next Phases | `Mac-HR/docs/prd/PRD-next-phases.md` · `~/workspace/shiftly-macqhr/PRD-next-phases.md` |
| Tenant isolation audit | `~/workspace/shiftly-macqhr/phase-a/tenant-isolation-audit.md` |
| Phase A fix working copies + commit plan | `~/workspace/shiftly-macqhr/phase-a-fix/` |
| Frontend + seed test report | `~/workspace/shiftly-macqhr/frontend-check/TEST-REPORT.md` |
| Browser-agent test tasks | `Mac-HR/docs/qa/browser-agent-test-tasks-phase-a.md` |
| Browser-agent test report (29 Nov) | `Mac-HR/docs/qa/browser-agent-test-report-2026-11-29.md` · `~/workspace/shiftly-macqhr/phase-a/BROWSER-AGENT-TEST-REPORT-2026-11-29.md` |
| Platform privacy architecture design | `~/workspace/shiftly-macqhr/DESIGN-platform-privacy-architecture.md` + `architecture-diagram.html` |
| Phase C report | `Mac-HR/docs/qa/phase-c-report.md` · `~/workspace/shiftly-macqhr/phase-c/PHASE-C-REPORT.md` |
| Phase D report | `Mac-HR/docs/qa/phase-d-report.md` · `~/workspace/shiftly-macqhr/phase-d/PHASE-D-REPORT.md` |
| Phase E report | `Mac-HR/docs/qa/phase-e-report.md` · `~/workspace/shiftly-macqhr/phase-e/PHASE-E-REPORT.md` |
| Phase E commands (verify + push) | `Mac-HR/PHASE-E-COMMANDS.txt` |
| Phase G report | `Mac-HR/docs/qa/phase-g-report.md` · `~/workspace/shiftly-macqhr/phase-g/PHASE-G-REPORT.md` |
| Phase G commands (verify + push) | `Mac-HR/PHASE-G-COMMANDS.txt` |
| Local DB setup runbook | `Mac-HR/backend/LOCAL-DB-SETUP.txt` |
| Safe migration commands | `Mac-HR/backend/COMMANDS-TO-RUN.txt` |
| One-push commands | `Mac-HR/PUSH-EVERYTHING.txt` |
| Theme mockups | `~/workspace/shiftly-macqhr/themes/` (Theme 2 = Emerald + Sand, chosen) |

---

*End of document. Prepared 29 Nov 2026 from verified sources: the PRD, the Phase A audit and fix reports, the frontend/seed test report, the browser-agent test report of 29 Nov 2026, the platform privacy design document, and Talha's own terminal outputs (migrate status, generate, seed, build, typecheck) shared in chat. Items marked ⏳/pending have not been done yet; nothing in this document claims otherwise.*

*Updated 30 Nov 2026 (Phase E session): Phases B–D marked done/verified/pushed at `5f104f5d` from the 30 Nov green verify run and Talha's push confirmation; Phase E section added (§7 B–E checklist) from `docs/qa/phase-e-report.md`. Phase E is built but explicitly NOT yet verified or pushed — its status will change only on Talha's `PHASE-E-COMMANDS.txt` run.*

*Updated 1 Dec 2026 (Phase G session): Phase E marked done (verified green, gate signed, pushed at `0be32a8e` on 1 Dec); Phase G built and recorded in §9 + §10 from `docs/qa/phase-g-report.md`. Phase G is explicitly NOT yet verified or pushed — its status changes only on Talha's `PHASE-G-COMMANDS.txt` run.*

*Updated 1 Dec 2026 (Demo Seed): standalone demo seed built — `backend/prisma/seed-demo.ts` (report `Mac-HR/docs/qa/demo-seed-report.md`, run steps `Mac-HR/DEMO-SEED-COMMANDS.txt`). Two demo businesses (demo-retail / demo-logistics, 12 users each, password Password123!) with data in every module: attendance, leaves in all approval states, claims, a LOCKED payroll run + WPS, documents (incl. one expired ID), performance (retail SELF_REVIEW, logistics RELEASED), notifications, audit logs, outbox. Idempotent, local-DB-only guard, never touches the platform seed. Agent-side validated (typecheck + full execution against a schema-validating fake client); first real run is Talha's.*
