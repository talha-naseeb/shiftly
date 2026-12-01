# Shiftly / MacqHR — Design Document: Platform Privacy Architecture

**Question this document answers:** As the Shiftly platform owner (super admin), Talha can create client businesses — but should he be able to see inside them (their employees, salaries, personal data)? If not, how do we architect the system so he *cannot*, what role does encryption play, and how does this compare to ZenHR?

**Status:** DESIGN ONLY — no code was changed for this document.
**Date:** 2026-11-29 · **Author:** Muse (senior architect / PM review, at Talha's request)
**Evidence base:** read-only code inspection of `Mac-HR` on 2026-11-29 (platform workspaces controller/service, PlatformWorkspacesView, employees create/read flows, seed).

---

## 1. The problem Talha spotted

While testing, Talha (signed in as admin) could create employees and see **total basic salaries of every employee**. His instinct: this is wrong for a multi-client product. His proposed model:

> "Instead of creating employees, I create one **business**. In that business I create one **admin** for that business (e.g. a client called MacqHR, with an account tied to their admin's email). Inside that business, **their admin** creates their employees, managers, and levels. And instead of showing everything to the super admin, make the data **encrypted**."

This document validates that instinct, shows what the code already does, names the one real gap, and designs the complete solution.

## 2. What the code already does (verified 2026-11-29)

**Already correct — the platform layer is clean:**
- The platform API has exactly two endpoints (`GET /platform/workspaces`, `PATCH /platform/workspaces/:id`, behind `PlatformAdminGuard`). The list returns, per business: name, slug, type, country, plan, status, **seat counts only**, and the **owner account {id, email, fullName}**. No employee rows, no salaries, no personal data.
- `PlatformWorkspacesView` displays exactly that: Workspace / Owner (name + email) / Plan / Seats / Status. **No salary or employee-level field exists in the file.**
- Employee creation (`POST /employees`) requires the caller to be HR_ADMIN/SUPER_ADMIN **of the active workspace** and fails closed without a workspace context. A platform admin who is not a member of a client's workspace **cannot** enter it: workspace switching requires an active membership (403 otherwise), and invites require already being that workspace's OWNER/HR_ADMIN.
- Salary reads (`GET /employees/admin`) are filtered by the caller's workspace memberships. Colleague profile views use a limited select whose code comment states: *"never compensation, identity numbers, leave balances."*

**Why Talha saw everything anyway:**
- The seed account `admin@shiftly.app` is **both** platform admin **and** OWNER member of the `shiftly` workspace. In Employees/Payroll he was wearing the *business-admin* hat of his own workspace — not the platform hat.

**The one real gap:**
- `POST /workspaces` (platform-guarded) creates a workspace and makes **the platform admin himself the OWNER member** of it. So if Talha onboards MacqHR through that action, he becomes their owner-member *by design* — and then their Employees/Payroll views legitimately show him their salaries. The leak path is in the **onboarding step**, not in the platform console.

## 3. Design principles

1. **Two planes, never mixed.** The *platform plane* (owner: businesses, plans, billing, health) and the *tenant plane* (each business's HR data) are separate worlds. An identity in one plane holds no standing access in the other.
2. **Zero standing access.** The platform admin has **no membership** in any client workspace — not "access but won't look", but *cannot* look. Policy enforced by the same membership checks that passed the Phase A audit.
3. **Encryption protects against the wrong reader; access control decides who the right readers are.** Encryption is a second wall, never a substitute for the first.
4. **Every exceptional access is visible to the client.** If Shiftly support ever enters a client's data, the client can see that it happened, when, and why.
5. **Sell the privacy.** For Saudi/Gulf HR data (salaries, iqama numbers, IBANs), "even we cannot see your data" is a sales argument, not just engineering hygiene — see §8.

## 4. Target architecture — data visibility matrix

| Data | Platform admin (Talha) | Business HR Admin | Manager | Employee |
|---|---|---|---|---|
| Business name, country, plan, status | ✅ | ✅ (own) | — | — |
| Seats used / purchased, member count | ✅ | ✅ (own) | — | — |
| Business owner's name + email | ✅ | ✅ | — | — |
| Employee list & profiles | ❌ | ✅ (own business only) | Team only, limited fields | Self only |
| Salaries / allowances | ❌ | ✅ (own business only) | ❌ | Own payslip only |
| IBAN, iqama, national ID, passport | ❌ | ✅ (own business, masked by default) | ❌ | Own only |
| Documents (contracts, IDs) | ❌ | ✅ (own business only) | ❌ | Own only |
| Attendance / leave / claims | ❌ | ✅ (own business only) | Team approvals only | Own only |
| Platform audit (create/suspend/plan changes) | ✅ | Sees entries about own business | — | — |
| Support access sessions (§7) | Requests | **Approves + sees log** | — | — |

Rules that enforce the matrix:
- Platform endpoints use dedicated DTOs that **never select** employee/salary/identity columns — the data is not filtered out of a full row; it is never queried.
- The platform account is **forbidden from holding memberships** in client workspaces (guard at workspace-create and invite-accept: a platform admin identity cannot be added as a member of a BUSINESS workspace other than Shiftly's own internal one).
- Tenant endpoints keep the Phase A behaviour: workspace context required, fail closed, cross-tenant IDs return 404.

## 5. Target onboarding flow (the fix for the §2 gap)

1. Platform admin, in the Super Admin console: **"Create business"** → enters business name + the **client admin's email** (+ plan, seats).
2. Backend creates the workspace and an **OWNER membership for the client's email** (invited state), and emails an activation link. **No membership is created for the platform admin.**
3. Client admin opens the link, sets their password, and lands inside *their* business — as its owner.
4. Client admin invites/creates their HR admins, managers, and employees (or imports them by Excel), sets salaries and reporting lines. All of it visible only inside that business.
5. Platform admin afterwards manages only: plan, seat cap, suspend/activate — the existing `PATCH /platform/workspaces/:id`.

Until this endpoint exists, the safe interim flow (zero new code): the client registers via the existing `/auth/register` (which creates user + workspace + OWNER membership for the registering email), and Talha only adjusts plan/seats/status from the platform console.

## 6. Encryption design

Encryption answers Talha's "instead of showing everything" at the *storage* layer — anyone opening the raw database (TablePlus, a leaked backup, a stolen disk) should see scrambled text for the fields that matter most. It does **not** replace §4: if the application happily decrypts for the wrong role, encryption changes nothing on screen.

**Layer 1 — in transit:** HTTPS/TLS everywhere (already the deployment default).
**Layer 2 — at rest:** database/storage volume encryption (Neon/Postgres and file storage provide this). Protects disks and backups as a whole.
**Layer 3 — field-level, per business (the differentiator):** encrypt the highest-sensitivity fields *inside* the database:
- **Fields:** IBAN, iqama number, national ID, passport number — and document file contents at upload.
- **Method:** envelope encryption. Each workspace has its own data key (DEK); the DEK is wrapped by a master key (KEK) held outside the database (environment/KMS). A row from MacqHR can only be decrypted with MacqHR's key, inside a request already authorized for MacqHR.
- **Effect:** raw DB browsing shows ciphertext (`enc:v1:…`), a backup leak exposes nothing readable, and one client's key compromise exposes only that client.
- **Salary is deliberately NOT field-encrypted:** payroll must sum, compare, and run rules over salaries; encrypting it would break calculations or force decrypt-everything patterns that defeat the purpose. Salary is protected by §4 access control (platform never queries it; only the business's HR roles do) plus audit logging of every salary view/export (§7). This is the industry-standard trade-off and should be stated honestly in client-facing material.

## 7. Audit and break-glass support access

- **Audit by default:** platform actions (create business, plan/seat change, suspend) are written to a platform audit log; inside a business, salary exports, document downloads, and admin changes are written to that business's audit log.
- **Break-glass (the only door into client data):** if a client needs hands-on support —
  1. Platform admin requests support access to that business, with a reason.
  2. The **client's admin approves** it in their panel (or by email link).
  3. Access is time-limited (default 2 hours), scoped (read-only unless the client approves more), banner-visible in the client panel while active, and **every action is audit-logged for the client to review**.
  4. It expires automatically; there is no permanent back door.
- This turns a trust problem into a feature: ZenHR-style vendors typically hold silent, standing support access; Shiftly's answer is *client-approved, client-visible* access.

## 8. ZenHR comparison — and how Shiftly does it better

What is established about ZenHR's model (from the Nov 2026 comparison): one web platform + one mobile app with role-based views, recruitment as a separate product (ZenATS), vendor-hosted cloud, and a managed onboarding/implementation process measured in weeks. Like most large SaaS HR vendors, their operating model assumes vendor-side operational access to tenant data for support and administration — the client trusts the vendor's internal controls, which the client cannot see.

| Dimension | ZenHR-style model | Shiftly target (this design) |
|---|---|---|
| Surfaces | 1 platform (role-based) + 1 app | Same 2+1 model (already decided) |
| Onboarding | Vendor-led implementation, weeks | **Same-day**: owner creates business + invites client admin; client self-serves from minute one |
| Vendor visibility into salaries/IDs | Governed by vendor's internal policy; not client-visible | **Architecturally impossible** for platform admin (no membership, platform DTOs never query it) |
| Raw database exposure | Vendor's at-rest encryption | At-rest **plus per-business field-level encryption** for IBAN/ID numbers — even DB browsing shows ciphertext |
| Support access | Standing vendor access, client trusts policy | **Break-glass**: client approves, time-boxed, fully logged *for the client* |
| Proof to the client | Certifications & contracts | Certifications **plus an in-product access log the client can open any time** |

The honest caveat: Shiftly cannot out-certify ZenHR on day one. It *can* out-design them on the one axis Gulf clients feel most — "who can see our people's salaries and iqama numbers?" — and make the answer demonstrable in the product, not just promised in a contract.

## 9. Implementation plan (PM view — phased, nothing starts without Talha's go)

**Phase A addendum (small, do with the current push cycle):**
- A1. Platform onboarding action: create workspace + invite client owner by email, no platform-admin membership (§5). Backend endpoint + one console form.
- A2. Guard: platform admin identities cannot be added as members of client BUSINESS workspaces.
- A3. Tests: browser tasks 28–30 (already added to the test list) + API tests for A1/A2.
- Interim rule (effective immediately, zero code): onboard clients via `/auth/register`; never via platform `POST /workspaces`.

**Phase D (surfaces):**
- D1. Super Admin console gets the §5 onboarding UI; the console physically separates "businesses" from any workspace content (it never renders tenant screens).

**Phase E (hardening — where encryption belongs):**
- E1. Field-level envelope encryption for IBAN / iqama / national ID / passport + document files, per-workspace keys (§6). Includes a migration that encrypts existing rows and a TablePlus spot-check that columns show ciphertext.
- E2. Audit logging for salary views/exports and document downloads inside each business.
- E3. Break-glass support access (§7): request → client approve → time-boxed session → client-visible log.

**Risks / notes:**
- Key management is the critical discipline in E1: lose the master key and the encrypted fields are unrecoverable — the KEK must live in a managed secret store with backup, never in the database or the repo.
- Field encryption removes the ability to search/sort by those fields in SQL; acceptable because IBAN/ID numbers are looked up by employee, never searched directly (verified against current query patterns in the Phase A audit).
- A1 changes onboarding, so it needs its own gate evidence (API + browser E2E) under the existing gate discipline.

## 10. Decisions for Talha

1. Approve the §4 visibility matrix as a permanent product rule?
2. Approve A1+A2 as a Phase A addendum (before or after the current push)?
3. Confirm E1's field list (IBAN, iqama, national ID, passport, document files) — anything to add (e.g. employee personal email/phone)?
4. Break-glass default duration: 2 hours, read-only — agreed?
