# Setup Wizard — Report (2026-12-01)

Step-by-step setup wizard for the Shiftly web-admin, built per Talha's approval
after the Workspaces & SSO tour. **Presentation/guidance layer only** — no API,
payload, or save-flow behaviour changed anywhere. Working tree only; nothing
committed or pushed.

## Build 1 — Platform onboarding wizard (Platform Tenants view)

`web-admin/src/components/PlatformWorkspacesView.tsx` — the flat
"Onboard a New Business" form is replaced, in the same Card, by a stepper:

- **Step indicator**: numbered circles (emerald check when done, brand-filled
  when current) with labels — Business / Owner account / Plan & seats / Review.
- **Step 1 — Business**: Business name (required), Business name (Arabic,
  optional). Note under the fields states the truthful server defaults:
  the workspace starts as SA / Asia/Riyadh / SAR and the client admin can
  change country/timezone/currency later in Workspace Settings.
- **Step 2 — Owner account**: Client admin email (required), Client admin
  name (optional), plus an info notice: *"This person becomes the workspace
  Owner — the client admin who runs the business in Shiftly. You are not added
  as a member of their workspace and never see their employee data."*
- **Step 3 — Plan & seats**: the three API plans as radio cards
  (Business Starter / Business Growth / Enterprise) with the real entitlement
  facts (default seats + headline features, mirrored from the backend
  `getEntitlementsForPlan`), plus the optional Seats purchased field.
- **Step 4 — Review**: read-only summary (business, Arabic name, owner,
  plan & seats) and a note that the workspace goes live ACTIVE immediately;
  the existing **Create Business** button (same `handleCreate`, same API call,
  same success/error toasts).
- **Step 5 — Done**: success panel — workspace name + slug, ACTIVE badge,
  owner, plan & seats; the handover block (below); **Onboard another
  business** (resets the wizard) and **View tenants list** (smooth-scrolls to
  the tenants card, which gained `id="platform-tenants-list"`).

Navigation: Back / Continue; Continue and Create are disabled until the step
is valid. Gating mirrors the API's own rules (name ≥ 2 chars per DTO
`@MinLength(2)`; owner email must be a valid email; owner name ≥ 2 chars when
provided; seats an integer 1–100000 when provided). One extra guard the old
form lacked: entering the operator's **own** email as client admin is blocked
inline with an explanation — the backend rejects it too
(`createClientWorkspace` throws "must belong to the client, not to the
platform operator").

### Create-payload mapping (unchanged code path)

| Wizard step | Field | API field (`POST /platform/workspaces`) |
|---|---|---|
| 1 Business | Business name | `name` (trimmed, always sent) |
| 1 Business | Business name (Arabic) | `nameAr` (only when non-empty) |
| 2 Owner account | Client admin email | `ownerEmail` (trimmed, always sent) |
| 2 Owner account | Client admin name | `ownerName` (only when non-empty) |
| 3 Plan & seats | Plan card | `planCode` (always sent) |
| 3 Plan & seats | Seats purchased | `seatsPurchased` (number, only when finite and > 0) |

Not sent by the form before or now (server defaults apply): `country` = SA,
`timezone` = Asia/Riyadh, `currency` = SAR, `leaveApprovalPolicy` =
MANAGER_ONLY. Seat semantics per backend: a provided `seatsPurchased`
overrides the plan's seat cap; when omitted the plan default applies
(Starter 10 · Growth 50 · Enterprise 10,000) — the wizard copy says exactly
this.

### How the client-admin handover really works (from the backend code)

`WorkspacesService.createClientWorkspace` → `WorkspaceLifecycleService.createClientWorkspace`
(`backend/src/modules/workspaces/workspace-lifecycle.service.ts`), read-only
research for this report:

1. The workspace is created **ACTIVE immediately** (type BUSINESS,
   subscription provider INTERNAL / status ACTIVE). There is no separate
   activation step.
2. If the owner email has **no existing account**, the server generates a
   one-time **temporary password** (bcrypt-hashed), creates the user with
   `mustChangePassword: true` and web-admin access, and adds an **ACTIVE
   OWNER membership**. The platform operator receives **no membership** in
   the client workspace. The operator's own email — and any platform-operator
   account's email — is rejected as the owner email.
3. If the email **already has an account**, no password is created
   (`accountCreated: false`); that user simply gains the OWNER membership
   and keeps their existing password. The Done step states this case
   explicitly instead of showing a password.
4. A **welcome email is enqueued** via the outbox
   (`CLIENT_ADMIN_WELCOME_EMAIL`, subject "Welcome to Shiftly — Your Business
   Workspace & Temporary Password") — non-blocking if mail transport is down.
   Note: the queued email payload carries login context but **not the
   password value**, so the one-time password returned in the API response is
   the reliable handover channel — the Done step tells the operator to share
   it securely.
5. The client admin signs in with their email + the temporary password, is
   **forced to set a new password at first sign-in**, and lands in their
   workspace as Owner. The Done step lists these three steps verbatim.

**One deliberate presentation change**: previously the temporary password
appeared in `TemporaryPasswordModal` after creation. It now appears inside
the wizard's Done step instead (same one-time display, copy button, and
"shown once" warning, copied from that modal's pattern) — showing both would
duplicate the same secret. The modal component itself is untouched and the
success toast behaviour is unchanged.

## Build 2 — SSO setup checklist (Workspaces & SSO → SSO & Group Mapping)

`web-admin/src/components/workspaces/WorkspaceSsoPanel.tsx` — a numbered
"SSO setup guide" header now sits **above** the existing form inside the same
Card. The form itself — fields, bindings, positional element order, save
behaviour — is byte-for-byte untouched.

Five steps, each with one line of plain guidance (EN + AR):

1. **Provider & domain** — choose Microsoft (Entra ID) or Google Workspace;
   enter the staff email domain.
2. **App credentials** — Microsoft: copy the Directory (tenant) ID and
   Application (client) ID from the Entra app registration. Google: paste the
   OAuth Client ID from Google Cloud Console (tenant ID noted as
   Microsoft-only).
3. **Client secret** — create it in the app registration; write-only, masked
   after saving.
4. **Group mapping** — one row per IdP group → the Shiftly role its members
   receive.
5. **Options & activate** — default role / auto-provisioning / Enforce SSO,
   then Status → VERIFIED and Save.

Completion state is **derived read-only** from the values already loaded into
or typed into the form (no new API calls, nothing persisted):

- Step 1 done ⇔ domain non-empty.
- Step 2 done ⇔ client ID non-empty **and** tenant ID non-empty
  (tenant ID waived when provider is Google — it is a Microsoft concept).
- Step 3 done ⇔ a secret is already stored (`clientSecretMasked` present on
  the loaded config) **or** a new secret is currently typed in the field.
- Step 4 done ⇔ at least one group row has both a group ID and a group name.
- Step 5 done ⇔ status is VERIFIED.

The header shows progress ("2 of 5 complete" badge, success tone at 5/5);
the first incomplete step is highlighted. The checklist renders **no form
controls** and lives outside the `<form>`, so the `uiStateGuards.test.ts`
positional pinning (it locates the form via the domain input and queries
within it) is unaffected. It also never echoes config values, so the guard
test's "switched workspace leaves no trace of the old domain" assertion
still holds.

## Files changed (2, web-admin only)

- `web-admin/src/components/PlatformWorkspacesView.tsx` — onboarding wizard
  (steps, gating, Done panel), tenants card anchor id; TemporaryPasswordModal
  no longer used by this view.
- `web-admin/src/components/workspaces/WorkspaceSsoPanel.tsx` — setup-guide
  derivation + checklist header; form untouched.

No backend, prisma, docs (other than this report's Mac copy), Phase G, or
QA-fix files were touched. No exported prop interfaces changed, so
`WorkspacesView` / `App` integration is unaffected. No new dependencies, no
new files in the app source.

## Verification

- **Real typecheck**: both changed files were compiled with the project's
  exact `tsconfig` (strict, `noUnusedLocals`, `noUnusedParameters`) against
  their full import closure and the project's real dependency versions
  (react 18.3.1, lucide-react 0.383.0, typescript 5.4.5) — `tsc --noEmit`
  exit 0, zero diagnostics.
- Mac copies are **byte-identical** (`cmp`) to the typechecked VM copies;
  edited regions were read back on the Mac after writing.
- **Not verified here**: the full web-admin build, the vitest suite
  (`uiStateGuards` etc. actually executing), and in-browser behaviour — those
  are Talha's `npm run verify:all`. The guard-test compatibility above is by
  construction (checklist outside the form, no new controls), not by a test
  run.

## Commit (run after the Phase G and QA-fix commits)

```
cd /Users/talhajutt/Desktop/Mac-HR
git add web-admin/src/components/PlatformWorkspacesView.tsx web-admin/src/components/workspaces/WorkspaceSsoPanel.tsx docs/qa/setup-wizard-report.md
git commit -m "feat(web-admin): step-by-step setup wizard — platform onboarding stepper + SSO setup checklist"
```
