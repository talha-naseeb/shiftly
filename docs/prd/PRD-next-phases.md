# Shiftly / MacqHR — PRD: Next Phases Plan

**Product:** Shiftly (package: `shiftly-mobile` / `shiftly-backend`) — product name **MacqHR**, Employee Self-Service & HR Management for Macquires, evolving into a multi-tenant B2B SaaS HR platform.
**Codebase:** `~/Desktop/Mac-HR` on Talha's Mac — Expo/React Native mobile app, NestJS + Prisma/PostgreSQL backend (`backend/`), Vite + React web admin (`web-admin/`).
**Owner / Approver:** Talha (every phase requires his SHA-bound manual gate sign-off, per RULES.md).
**Date:** 28 Nov 2026
**Status baseline (verified from code, 27–28 Nov 2026):** Product Phases 1–13 implemented and approved through Gate G8. Phase 14 (Platform Super Admin Control Plane) and Phase 15 (ZenHR+ Enterprise & AI Copilot) implemented and automated-verified on `development`, Gates G9/G10 manual sign-off pending. Phase 16 in progress. Verification at last full run (14 Nov): 65 mobile tests; 158 backend unit tests (22 suites); 93 isolated-DB API tests (13 suites); 31 admin tests; `npm run verify:all` green.
**Known baseline problems this PRD fixes:** README and SPRINT_PLAN contradict each other and both lag the code (code changed 25–27 Nov, tracker stopped 14 Nov); three failed Render deploys for shiftly-backend on 11 Nov 2026 never diagnosed; attendance anti-spoofing is client-asserted; no async queue; no observability; no Recruitment or Performance modules (the two biggest ZenHR gaps).

---

## 1. Product decisions locked by this PRD

1. **Surface architecture = 2 + 1.** One unified client web panel (Employee / Manager / HR Admin, role-based views) + one mobile app (all roles) + one thin, separately deployed **Platform Super Admin Console** for the Shiftly owner only. No separate admin app per client; all clients share the same panel and app, isolated by Workspace.
2. **One backend, three identity levels that never mix:** Platform Admin (owner, `PlatformAdminGuard`, `/api/platform/*`) → Workspace HR Admin → Manager/Employee (`UserRole`: EMPLOYEE, MANAGER, HR_ADMIN, SUPER_ADMIN within a workspace via `Membership`).
3. **Tenant isolation is a P0 invariant:** every business query is workspace-scoped; enforced in code *and* tested with cross-tenant leak tests (Phase A), with Postgres Row-Level Security evaluated as defence-in-depth.
4. **Gate discipline stays:** implement → automated tests → `verify:all` green → **browser-agent end-to-end testing** → manual checklist (EN/AR, light/dark, physical device where relevant) → Talha signs `docs/qa/gates/phase-<N>.md` bound to the commit SHA → only then push/merge. Any new commit invalidates the gate.
5. **ZenHR parity target:** match ZenHR's model (one platform, role-based ESS/MSS, web + mobile) and close its module gap — Performance in Phase G (Recruitment deferred, see Phase F).
6. **Client onboarding flow = ZenHR model (confirmed by Talha, 28 Nov 2026):** ONE single client panel for all clients, combined with the separate owner Super Admin Console. Flow: (1) a company discovers Shiftly on the public website and books a demo / requests an account — there is **no employee self-signup and no instant public company registration**; (2) the Shiftly owner reviews the request and creates the company's **Workspace** from the Super Admin Console, setting plan and seat cap (backed by `/api/platform/workspaces`, Phase 14); (3) the company's first HR Admin receives their login by email and activates it; (4) the HR Admin registers the employees inside the client panel — individually or by Excel/CSV bulk import — and assigns roles and reporting lines; (5) employees receive an invite/activation email, set their password, and log in to the same client panel (ESS view) and the mobile app. Employees never register themselves. Target advantage over ZenHR: same-day onboarding instead of ZenHR's 2–6 week implementation.

## 2. Testing doctrine (applies to every phase)

Every phase is tested at five layers; a phase is not "done" until all five pass and evidence is recorded in its gate file:

1. **Unit tests** (Jest backend/mobile, Vitest admin) for new/changed logic.
2. **API tests** against an isolated database (`macqhr_test`) — including negative cases (wrong role, wrong workspace, expired session).
3. **End-to-end browser-agent testing:** Muse browser agents drive the real web panel (and the deployed staging API) through complete user journeys per role — login, approvals, payroll run, workspace switching, super-admin actions — in English and Arabic, light and dark, checking for console errors, broken routes, and wrong-role visibility. Findings are logged as defects in the gate file, fixed, and re-tested.
4. **Mobile verification:** typecheck + Jest suite; manual physical-device checklist for attendance/location features.
5. **Regression:** full `npm run verify:all` (mobile + backend + admin) with zero failures.

---

## Phase A — Truth, Gates & Tenant Isolation (P0)
**Goal:** Make the record true and the multi-tenant boundary provably safe before any new feature work.

Scope:
- Rewrite README status section and SPRINT_PLAN to the verified current state; archive stale claims.
- Talha decisions: sign or reject Gate G9 (Phase 14) and Gate G10 (Phase 15) on current `development` HEAD.
- Audit **every** Prisma query in `backend/src/modules/**` for workspace scoping; produce a per-module isolation table (query, scoped?, evidence).
- Add a tenant-context guard/middleware so workspace scope cannot be forgotten by default; evaluate Postgres RLS and record the decision.
- Fix the duplicate reporting-line fields (`User.managerId`/`reportsToId` vs `Membership.reportsToMembershipId`) — pick Membership as source of truth, migrate, remove duplicates.

Testing:
- New cross-tenant API test suite: two seeded workspaces; every list/detail endpoint is probed with the other tenant's token and IDs — all must return 404/403 with zero data leakage (target: 100% endpoint coverage, listed in the gate file).
- Browser-agent E2E: log in as HR Admin of Workspace A and Workspace B in separate sessions; verify no cross-visible employees, payroll, or documents.
- `verify:all` green; gate file records the isolation table + test counts.

**Exit gate:** GA — Talha sign-off on docs truth + isolation evidence.

## Phase B — Attendance Integrity (Device Attestation)
**Goal:** Attendance evidence is verified by a trusted service, not asserted by the client.

Scope:
- Android: Play Integrity API verdict required on punch; iOS: App Attest / DeviceCheck.
- Server: verify attestation tokens in `attendance.service.ts`; punch status (`VERIFIED`/`FLAGGED`/`REJECTED`) set from verified evidence only; failed attestation → FLAGGED + AttendanceException, never silently VERIFIED.
- Remove remaining client-asserted trust (`biometricVerified` default, mock/root booleans become signals, not proof).
- Offline queue: signed payloads (HMAC/device key) with server-side replay protection; secure the currently disabled sync endpoint or formally remove the UI promise.

Testing:
- Unit/API: forged, replayed, and expired attestation tokens rejected; exception rows created.
- Device testing on a physical Android + iPhone: genuine punch passes; rooted/emulator/modified-client punch is flagged.
- Browser-agent E2E: HR reviews flagged punches and exceptions in the web panel end to end.

**Exit gate:** GB — attestation evidence + device test record signed by Talha.

## Phase C — Async Platform (Queue, Notifications, Integrations)
**Goal:** Nothing user-facing blocks on, or is lost with, a request.

Scope:
- Add BullMQ + Redis; move notification dispatch, Teams/Outlook delivery (via the existing `IntegrationOutboxEvent` pattern), WPS/payroll exports, and document-expiry alerts to workers with retry + dead-letter handling.
- Real push delivery to `DeviceToken`s (FCM/APNs); in-app notification centre stays the source of truth.
- Idempotency keys on all outbound events; admin view of failed jobs.

Testing:
- API/load: kill a worker mid-job — jobs resume, no duplicate sends (idempotency verified).
- Browser-agent E2E: leave approval triggers manager + HR notifications visible in panel and recorded in DB; export downloads a correct WPS file.
- Soak: 500 queued events processed with zero loss in staging.

**Exit gate:** GC.

## Phase D — Surfaces: 2 + 1 (reframed Phase 16)
**Goal:** Deliver the architecture diagram: unified client panel + thin owner console.

Scope:
- `web-admin` becomes the unified **Client Panel**: role-based navigation (Employee ESS web views, Manager MSS views, HR Admin full console) driven by session role + Membership; no role switchers.
- Extract the **Platform Super Admin Console** into its own build/deploy on a separate subdomain: workspace list, plan/seat management, suspend/activate (backed by existing `/api/platform/workspaces` + `PlatformAdminGuard`), platform audit view. MFA required for platform admins.
- Shared UI kit + API client package so the two web surfaces don't drift.
- Resolve the Phase 16 QA audit gaps (dropdowns, checklist/shift UI actions, mobile notification/FAB overlap, environment routing).
- **Public marketing website (added by Talha, 28 Nov 2026):** Shiftly also gets ONE public website — a single marketing/landing site for the Shiftly application (not per client): hero + product story, features (attendance, leave, payroll, claims, documents, AI copilot), screenshots of the mobile app and client panel, pricing/plans, app-store links, demo-booking/contact form, EN + AR (RTL). Built in the same Theme 2 Emerald + Sand identity as the panel, one codebase, deployed on the public domain; the client panel and super admin console live on their own subdomains and are linked (Login button) but are not part of the website.
- **Theme (decided by Talha, 28 Nov 2026): Theme 2 — Emerald + Sand.** Premium Saudi-corporate look: white/soft-sand surfaces, emerald green sidebar and primary accents, subtle gold highlights. A dark variant is to be derived from the same emerald palette during Phase D (not the violet theme, which was rejected).

Testing:
- Browser-agent E2E matrix, per role × surface × language (EN/AR) × theme: Employee, Manager, HR Admin, Platform Admin journeys, including *negative* checks (employee cannot see admin routes; HR Admin cannot reach platform console; direct-URL access denied server-side).
- Accessibility/overflow pass on the panel at mobile and desktop widths.

**Exit gate:** GD (supersedes the old G11 scope).

## Phase E — Backend Hardening & Scale
**Goal:** Remove the structural risks found in the Nov 2026 review.

Scope:
- Split god services: `workspaces.service.ts` (~50KB), `payroll.service.ts` (~41KB), `attendance.service.ts` (~28KB) into focused services per sub-domain, no behaviour change.
- Payroll rules engine: versioned statutory rule tables (GOSI, EOSB, tax/social per country) with effective dates; payroll runs pin the rule version used; anomaly guard from Phase 15 wired to the versioned rules.
- Move throttling/session rate limits to Redis (shared across instances); add pagination + range filters to all list endpoints still capped or unpaginated.
- Observability: structured logging, error tracking (Sentry or equivalent), health/readiness endpoints, deploy smoke check; **diagnose and close the 11 Nov Render deploy failures** and add a post-deploy verification step.
- Swagger: disabled in production by default (explicit opt-in only, authenticated).

Testing:
- Full regression `verify:all`; payroll golden-file tests: identical outputs before/after refactor for a fixed dataset across rule versions.
- Browser-agent E2E on staging after a real deploy: smoke journeys for all four roles.
- Load sanity: list endpoints paginated under 10k-employee dataset.

**Exit gate:** GE.

## Phase F — Recruitment (ZenATS parity) — **DEFERRED by Talha, 28 Nov 2026**
**Decision:** Recruitment is NOT in the current roadmap. It becomes a later module only after Phases A–E (+ Performance, if prioritised) are done. The scope below is kept for that future phase.
**Goal:** Close ZenHR's biggest module gap.

Scope (new `recruitment` module + schema):
- Jobs (workspace-scoped, branch, department), public careers page per workspace, candidate pipeline (Applied → Screening → Interview → Offer → Hired/Rejected), interview scheduling, offer letters from templates, convert hired candidate → Employee + Membership + onboarding tasks (reuses `OnboardingTask`).
- Role rules: HR Admin manages jobs; Managers see/advance their requisitions only.

Testing:
- API suite for pipeline transitions and role scoping (incl. cross-tenant).
- Browser-agent E2E: post a job → apply via careers page → advance candidate → issue offer → hire → employee record + onboarding tasks exist. EN/AR.

**Exit gate:** GF.

## Phase G — Performance Management
**Goal:** Close the second ZenHR gap.

Scope (new `performance` module + schema):
- Goal/OKR records (company → team → individual), review cycles, self + manager evaluations, 360 feedback, ratings calibration by HR, results visible to employee (mobile + web).

Testing:
- API suite for cycle state machine and visibility rules (peers cannot see others' reviews).
- Browser-agent E2E: HR opens a cycle → employee submits self-review → manager evaluates → HR calibrates → employee sees final result.

**Exit gate:** GG.

## Phase H — Production Readiness & Launch
Scope:
- Security pass: secrets rotation, CORS/helmet review, dependency audit, backup/restore drill on the production database, monitoring alerts.
- Data migration/onboarding for the first real client workspace; support runbook.
- Store submissions (EAS builds, store listings) and production deploy with the Phase E smoke suite as the release checklist.

Testing:
- Full browser-agent E2E regression on production (all roles, EN/AR), restore-from-backup verification, incident drill.

**Exit gate:** GH — launch decision by Talha.

---

## 3. Order, dependencies, and what starts now

A (truth + isolation) → B (attendance trust) → C (async) → D (surfaces + public website) → E (hardening) → G (performance) → H (launch). **F (recruitment) is deferred** — a later module, not in the current sequence.
A is the only phase that can start immediately; later phases each start only after the previous gate is signed. Performance (G) may not start before A–C pass — a new module built on an unproven tenant boundary or a synchronous notification path would inherit both flaws.

## 4. Risks
- Gate invalidation: any commit after a gate voids it — mitigated by the SHA-bound gate rule already in RULES.md.
- Attestation false negatives on old devices — mitigated by FLAGGED (not REJECTED) default in Phase B.
- Redis adds an operational dependency (Phases C/E) — use a managed Redis; document the fallback (in-process) mode for local dev only.
- Payroll refactor (Phase E) touching money code — mitigated by golden-file tests before any split.
