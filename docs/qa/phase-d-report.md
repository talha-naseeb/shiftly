# Phase D Report — Surfaces (2+1 Architecture) + Onboarding Fix + Outbox Scoping

- **Date**: 2026-11-30
- **Branch**: `development` (working tree only — no commits made; the combined test + push still runs from `Mac-HR/PHASE-D-COMMANDS.txt` / the earlier combined file, at Talha's hand)
- **Access**: Mac files-only link. No shell, tests, git, or migrations were run by the agent. Everything under "Verified" below is static verification only.
- **Untouched per instructions**: `docs/qa/gates/phase-14.md`, `phase-15.md`, `phase-b-attestation.md`, `phase-c.md`; `backend/src/modules/employees/employees.service.spec.ts`; all Phase C files (`backend/src/modules/queue/*`, `documents/document-expiry-alerts*`); also avoided `PayrollView.tsx` and `web-admin/src/api/client.ts` (concurrent edits seen in the tree on 2026-11-30).

---

## 1. Gap list found (audit before building)

**Work Item 1 — platform onboarding (privacy design §5/§9):**
- G1. `POST /workspaces` created the workspace **and an OWNER membership for the platform operator himself** — the one real gap named in `DESIGN-platform-privacy-architecture.md`. There was **no** platform-side create endpoint at all (`platform/workspaces` had only GET list + PATCH).
- G2. No UI for onboarding: `PlatformWorkspacesView` could list/edit tenants but had no "create business" form.

**Work Item 2 — outbox tenant attribution (Phase A/C carry-over):**
- G3. `IntegrationOutboxEvent` had **no `workspaceId`**; the admin outbox list/stats (`GET /integrations/admin/outbox`, `/stats`) returned every tenant's rows to any HR_ADMIN/SUPER_ADMIN.
- G4. Most producers did not stamp `workspaceId` into payloads (only TEAMS/OUTLOOK did), so a backfill alone would attribute only a minority of rows.

**Work Item 3 — Phase D surfaces (PRD §Phase D):**
- G5. **No marketing website existed** anywhere in the repo (PRD scopes it into Phase D; the 2026-11-27 decision confirms one public website).
- G6. **Theme 2 (Emerald + Sand) was not actually applied**: the `brand` scale was teal (#0D9488 family), light surfaces were slate, dark surfaces blue-black, the sidebar was a light surface, and the dark `<select>` option background was blue (#111c2e).
- G7. **F2 toast adoption had exactly one view left**: `AttendanceView` still funnelled all mutation outcomes (exception review, remote-request decision, shift create/assign, plus the shifts load error) into a single inline `StateNotice` banner. All other mutation views already use the shared toast (verified by audit — this supersedes the broader F2 wording in the 29 Nov browser report).
- G8. Super Admin console is a guarded route (`/platform`) inside the shared panel build — **not** the separate thin build/subdomain the 2+1 decision describes; platform-admin MFA does not exist. → deliberate partials, §5.
- G9. ESS/MSS exist only in the mobile app; the web panel is admin-only by server-side design (`canAccessWebAdmin`), verified in Phase A. Extending web ESS/MSS would reverse a verified behaviour → flagged as a product decision, §5.

---

## 2. What was built

### Work Item 1 — onboarding fix (design §5 target flow + §9 rule A2)
- **New `WorkspacesService.createClientWorkspace(actorUserId, dto)`**: requires a platform-admin actor; rejects the operator's own email and any platform-admin email as the client owner (A2 guard); creates the BUSINESS workspace (plan default `BUSINESS_STARTER`, seats via existing entitlements) and, in one transaction, an **OWNER/ACTIVE membership for the client** — find-or-create the client user by email (new accounts get a bcrypt-hashed generated temporary password, `mustChangePassword: true`, `canAccessWebAdmin: true`, role `SUPER_ADMIN` per the existing OWNER→role mapping). The operator gets **no membership**. Audit action `PLATFORM_WORKSPACE_CREATED`. A welcome email is queued through the existing outbox (non-blocking, same pattern as employee onboarding); the temporary password is returned **once** in the response, only when a new account was created.
- **New endpoint `POST /platform/workspaces`** (PlatformAdminGuard) using a new `PlatformCreateWorkspaceDto` (ownerEmail required).
- **`POST /workspaces` kept backwards-compatible**: with `ownerEmail` on a BUSINESS create it delegates to the same onboarding path (documented in the Swagger summary); without it, the legacy behaviour is unchanged (the operator's own seeded `shiftly` workspace flow is unaffected).
- The service now injects `OutboxQueueService` (QueueModule is `@Global` and exports it — no module change needed). The one manual construction site (the spec) was updated.
- **Tests**: 5 new cases in `workspaces.service.spec.ts` — creates workspace + client OWNER and never an operator membership; reuses an existing client account without a password reset or email; rejects a non-platform actor; rejects a platform-admin owner email (A2); `createWorkspace` with `ownerEmail` delegates.

### Work Item 2 — outbox workspace scoping
- **Schema**: `IntegrationOutboxEvent.workspaceId String?` + `Workspace` relation (`onDelete: SetNull`) + `@@index([workspaceId, status])`; `Workspace.integrationOutboxEvents` back-relation.
- **Migration** `20261130120000_outbox_workspace_scope` (hand-written, Phase A style): adds the column → backfills from `payloadJson ->> 'workspaceId'` **only where the value matches a real Workspace id** → adds a `BEFORE INSERT OR UPDATE` trigger that keeps the column populated from any producer payload carrying a valid workspaceId (this covers every current and future producer without touching the Phase C queue code) → index → FK. NULL rows stay unattributed and, per the Phase A rule, are invisible to workspace-scoped queries.
- **Admin queries scoped** (in `IntegrationsService`, which queries Prisma directly — queue files untouched): `listOutboxEvents` and `getOutboxStats` take a scope derived in the controller from the caller — platform admin → platform-wide (undefined); workspace admin → their `workspaceId` only; no workspace context → fail closed (empty list / zero stats). Scoped stats use a Prisma `groupBy` instead of the queue service.
- **Producer payload enrichment** (additive `workspaceId` keys, so the trigger attributes new rows at the source): employee welcome + password-reset emails; notification PUSH payloads (single + bulk, via a new optional `workspaceId` on `CreateNotificationDto`); missing-attendance reminders and the HR document-request email now pass their workspace through.
- **Tests**: new `integrations.service.spec.ts` — 6 cases (scoped list, platform unscoped, fail-closed null, scoped stats via groupBy, platform stats via queue, zero stats for null).

### Work Item 3 — Phase D surfaces
- **(a) Onboarding UI (closes G2)**: `createPlatformWorkspace()` in `workspacesApi.ts`; an "Onboard a New Business" card in `PlatformWorkspacesView` (business name, Arabic name, client admin email/name, business plan select, optional seats) with toast outcomes via the existing `notifyAction` bridge; on success the tenant list reloads and, when a new account was created, the one-time password is shown in the existing shared `TemporaryPasswordModal`. Copy on the card states the privacy rule (operator is not added as a member).
- **(b) F2 closed (G7)**: `AttendanceView` outcomes now float as toasts through `useToast()` (which no-ops safely without a provider, so direct-mount tests are unaffected). The setter kept its old shape, so all 10 call sites are unchanged; the inline banner, its dismiss button, and the now-unused `StateNotice`/`X` imports were removed. No test asserts the old banner strings (checked).
- **(c) Theme 2 applied (G6)**: token-level retokenization — **no class names changed anywhere**, so nothing else in the panel needed edits:
  - `tailwind.config.js`: `brand` scale → emerald (#059669/#10B981 family), `brand.navy` → deep emerald #06231B; additive `sand` scale and `gold` accent (#C9A227); `macq` palette values aligned (the palette has zero class usages — verified); shadow tints warmed.
  - `index.css`: light surfaces → sand (#F7F3EA canvas, warm-white cards, sand borders), ink warmed; dark surfaces → emerald-derived (#05110C canvas, #0A1C14 cards — no more blue-black); focus ring emerald in both themes; dark `<select>` options on emerald-dark instead of blue.
  - `Sidebar.tsx`: deep-emerald surface in both themes (`bg-brand-navy`, light emerald text scale, white/10 borders and hovers, emerald-300 focus rings), gold active indicator + count dot, logo switched to its `dark` surface variant; `ShiftlyLogo` badge hex updated to the same deep emerald.
- **(d) Marketing website (G5)**: new `website/` folder — static, no build step. `index.html` (EN) + `ar.html` (full Arabic RTL mirror) sharing one Emerald + Sand `styles.css`; hero with a CSS dashboard mock (no image assets), features (verified attendance, leave, payroll/WPS, documents + expiry alerts, AI copilot, bilingual), the 4-step onboarding flow from the locked ZenHR-style decision, pricing tiers matching the product plan codes/seat counts (no invented prices), and a demo-request form whose submission confirms via a floating toast in the product's own pattern. `website/README.md` lists the deploy-time TODOs.

---

## 3. Complete files-changed list

**Backend (13)**
1. `backend/src/modules/workspaces/dto/workspaces.dto.ts` — `ownerEmail`/`ownerName` on `CreateWorkspaceDto`; new `PlatformCreateWorkspaceDto`
2. `backend/src/modules/workspaces/workspaces.service.ts` — `createClientWorkspace`, delegation in `createWorkspace`, queue injection
3. `backend/src/modules/workspaces/workspaces.controller.ts` — Swagger summary documents the onboarding behaviour
4. `backend/src/modules/workspaces/platform-workspaces.controller.ts` — `POST /platform/workspaces`
5. `backend/src/modules/workspaces/workspaces.service.spec.ts` — queue mock + `user.create` mock; 5 onboarding tests
6. `backend/prisma/schema.prisma` — outbox `workspaceId`, relation, index, back-relation
7. `backend/prisma/migrations/20261130120000_outbox_workspace_scope/migration.sql` — **new**
8. `backend/src/modules/integrations/integrations.service.ts` — scoped list/stats (surgical edit; no Phase C logic touched)
9. `backend/src/modules/integrations/integrations.controller.ts` — caller-derived scope
10. `backend/src/modules/integrations/integrations.service.spec.ts` — **new**, 6 scoping tests
11. `backend/src/modules/employees/employees.service.ts` — `workspaceId` in welcome/reset email payloads
12. `backend/src/modules/notifications/notifications.service.ts` — `workspaceId` in PUSH payloads + HR document-request email
13. `backend/src/modules/notifications/dto/notifications.dto.ts` — optional `workspaceId` on `CreateNotificationDto`

**Web admin (7)**
14. `web-admin/src/api/workspacesApi.ts` — `createPlatformWorkspace` + result type
15. `web-admin/src/components/PlatformWorkspacesView.tsx` — create-business form + password modal wiring
16. `web-admin/src/components/AttendanceView.tsx` — toast bridge (F2)
17. `web-admin/src/components/Sidebar.tsx` — emerald sidebar
18. `web-admin/src/components/ShiftlyLogo.tsx` — badge hex → deep emerald (one line, Mac-side edit)
19. `web-admin/src/index.css` — sand light / emerald dark tokens
20. `web-admin/tailwind.config.js` — emerald brand scale, sand + gold tokens

**Website (5, all new)**
21. `website/index.html` 22. `website/ar.html` 23. `website/styles.css` 24. `website/script.js` 25. `website/README.md`

**Docs (3)**
26. `docs/qa/phase-d-report.md` (this report) 27. `docs/qa/gates/phase-d.md` (draft gate, PENDING) 28. `PHASE-D-COMMANDS.txt`

---

## 4. Verified vs unverified

**Verified (static, on the VM / via the file link):**
- esbuild transpile passes for every edited TS/TSX file (decorator-aware tsconfig for the Nest controllers); `tailwind.config.js` loads in Node and exposes the expected colour keys; website HTML parses and `script.js` passes `node --check`.
- Upload-back byte diffs are identical for: `workspaces.service.ts`, `workspaces.service.spec.ts`, `schema.prisma`, `integrations.service.ts`, `employees.service.ts`, `PlatformWorkspacesView.tsx`, `Sidebar.tsx`. For the remaining written files, `files.write` byte counts match the local files exactly.
- Before overwriting the six web-admin files, each was diffed against a fresh upload of the Mac version: the only differences were this phase's intended edits (no concurrent work clobbered).
- Existing-test safety checked by reading the specs: `notifications.service.spec.ts` asserts enqueue calls with `objectContaining` (additive payload field is safe); no web-admin test references the removed AttendanceView banner strings; `useToast` falls back to a no-op without a provider (read in `ToastProvider.tsx`).
- The scoped-stats/list shapes returned to the web-admin are unchanged (same fields), so the existing outbox UI keeps working.

**Unverified — needs Talha's run (see §6):**
- No TypeScript typecheck, no Jest run, no `prisma validate/generate`, migration **not applied** to any database, no runtime or browser check of any screen. Nothing in this report is marked PASS.
- Specific risks for the verify run, stated honestly:
  - `WorkspacesService` gained a third constructor dependency (`OutboxQueueService`). Nest DI should resolve it (QueueModule is `@Global`), and the only manual construction (the spec) was updated — but this is exactly what `verify:all` must confirm.
  - The migration's trigger/backfill SQL has never executed; it must first run against the **local** database via `migrate deploy` (§6), never `migrate dev`, never a reset.
  - Cross-referencing other callers of the changed integrations methods was done by code audit of the known callers (controller + queue controller + web-admin HTTP usage); the device content-search index proved stale during this session, so the Jest/typecheck run is the real backstop.

---

## 5. Deliberate partials (marked, not silently dropped)

1. **Super Admin console extraction** — the PRD's separate thin build/subdomain is **not** built. The platform console remains a guarded route inside the shared panel. Extracting it is a build/deploy change (second Vite entry + hosting), not a files-only change; recommended as the first Phase E item. The surface separation that exists today is route + `isPlatformAdmin` guard + this phase's onboarding UI living only in that view.
2. **Platform-admin MFA** — not implemented (no TOTP/ WebAuthn anywhere in the codebase today). Deferred with the console extraction.
3. **Web ESS/MSS views** — not built. The web panel is admin-only by verified Phase A behaviour (employees get 403 at admin login); ESS/MSS live in the mobile app. Adding employee web views reverses that behaviour and needs Talha's explicit product call.
4. **`/queue/*` admin endpoints** (`/queue/stats`, `/queue/jobs`, replay, drain) remain platform-wide — they live in Phase C files that were out of bounds for this phase. The integrations admin surface (the one the panel uses) is scoped; the queue endpoints should get the same treatment when Phase C files reopen.
5. **Outbox rows with no workspace context** (e.g. pushes from callers that have no workspace in scope) stay `workspaceId = NULL`: visible to the platform operator only, invisible to workspace admins (fail-closed, consistent with Phase A). The payload trigger attributes everything that carries a valid workspaceId.
6. **Retry-by-id endpoints** (`admin/outbox/:id/retry`, `dead-letter`) are unchanged: IDs are no longer discoverable cross-tenant through the scoped list, but the endpoints themselves do not re-check workspace ownership. Same treatment as (4) when Phase C files reopen.
7. **Marketing website demo form has no backend** — submission shows the confirmation toast only; no lead is stored or emailed. Login links point at the local panel URL and app links are placeholders; `website/README.md` lists exactly what to wire before publishing.
8. **Phase 16 mobile QA gaps** (notification/FAB overlap, environment routing) and a browser-agent E2E pass over the new surfaces were not attempted — both need running apps/devices, impossible over a files-only link. They are rows in the draft gate as AWAITING VERIFY.

---

## 6. Exact commands for Talha

Full copy-paste file: `Mac-HR/PHASE-D-COMMANDS.txt`. Summary:

```bash
# 1) Backend targeted tests (from Mac-HR/backend)
npx jest src/modules/workspaces/workspaces.service.spec.ts src/modules/integrations/integrations.service.spec.ts src/modules/notifications/notifications.service.spec.ts src/modules/employees --runInBand

# 2) Apply the outbox migration to the LOCAL database only
npx prisma migrate deploy        # NEVER migrate dev, NEVER accept a schema reset
npx prisma generate

# 3) Full gate (from Mac-HR root) — do not edit any file while this runs
npm run verify:all
```

Then the browser checklist in `docs/qa/gates/phase-d.md` (onboard a test business from the Platform view, confirm the operator is **not** a member, confirm the outbox list as a workspace admin shows only that workspace, check the emerald/sand theme in light + dark, open `website/index.html` and `website/ar.html`).
