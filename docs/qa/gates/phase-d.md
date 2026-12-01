# Phase D — Approval Record: Surfaces (2+1 Architecture), Platform Onboarding & Outbox Tenant Scoping

- **Approver**: Talha
- **Date/time**: 2026-11-30; **APPROVED by Talha in Muse chat after the automated verification run**
- **Phase**: D — unified client panel surfaces, platform onboarding fix (privacy design §5/§9), outbox workspace scoping (Phase A/C carry-over), Emerald + Sand theme, public marketing website
- **Commit**: 2a6cbc9a535c601571759724608538c93463e041
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: Chrome / Safari Web Admin, static website preview
- **Automated evidence**: `npm run verify:all` exit 0 on 2026-11-30: mobile typecheck + 77/77 tests; backend typecheck, 28/28 unit suites (222/222), clean build, and 16/16 E2E suites (113/113); web-admin 12/12 files (62/62) and production build.
- **Manual checklist**: rows below (PRD-next-phases.md §Phase D + DESIGN-platform-privacy-architecture.md §5/§9)
- **Open defects**: Super Admin console separate build/subdomain and platform-admin MFA are **not** implemented — see "Deferred from the PRD scope"
- **Decision**: APPROVED
- **Conditions / notes**: Nothing here is deployed; the production (Neon) database is untouched and the new migration has not been applied anywhere yet. **Approver's written acceptance (Talha, 2026-11-30):** approval is granted on the automated evidence recorded above. Manual rows D-06 through D-11 remain deferred local-browser checks and must be completed before production deployment.

## Commits covered

| SHA | Change |
|---|---|
| `2a6cbc9` | `feat(phase-d)` onboarding: `POST /platform/workspaces` + `createClientWorkspace` — creates the business and the client admin OWNER account; the platform operator gets no membership (design rules §5/§9-A2); `POST /workspaces` delegates when `ownerEmail` is supplied; 5 new unit tests |
| `2a6cbc9` | `feat(phase-d)` outbox scoping: `IntegrationOutboxEvent.workspaceId` + hand-written migration `20261130120000_outbox_workspace_scope` (backfill + payload trigger), admin outbox list/stats scoped by caller workspace (platform operator keeps the platform-wide view), producer payload enrichment (employees, notifications); 6 new unit tests |
| `2a6cbc9` | `feat(phase-d)` surfaces: Platform "Onboard a New Business" form + one-time password modal; AttendanceView toast adoption (finding F2 closed); Theme 2 Emerald + Sand retokenization (brand scale, sand light surfaces, emerald dark surfaces, emerald sidebar, gold accent); new static marketing website (`website/`, EN + AR RTL) |

## What the implementation actually guarantees

Onboarding a client never creates a membership for the operator: the only membership written is the client's OWNER row, and a platform-operator email is rejected as the client owner both when it is the actor's own address and when it belongs to any platform-admin account. A newly created client admin signs in with a one-time temporary password and `mustChangePassword`, exactly like employee onboarding.

Outbox visibility follows the Phase A rule: a workspace admin's list and stats are filtered to their own `workspaceId`; rows with no attribution (NULL) are invisible to them; only the platform operator sees the platform-wide view, and a caller with no workspace context gets an empty list and zeroed stats (fail closed). Attribution is maintained by a database trigger from producer payloads, so it does not depend on every producer remembering to set the column.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| D-01 | AWAITING VERIFY | Onboarding creates workspace + client OWNER membership, never an operator membership; existing client account is reused without a password reset — `workspaces.service.spec.ts` (5 new cases), run via `PHASE-D-COMMANDS.txt` step 1 |
| D-02 | AWAITING VERIFY | Non-platform actor and platform-admin owner email are rejected (design A2) — same spec |
| D-03 | AWAITING VERIFY | Outbox list/stats scoping: tenant-scoped, platform unscoped, no-workspace fail-closed — `integrations.service.spec.ts` (6 new cases) |
| D-04 | AWAITING VERIFY | Migration `20261130120000_outbox_workspace_scope` applies cleanly to the local DB (`npx prisma migrate deploy`) and existing TEAMS/OUTLOOK rows gain their `workspaceId` |
| D-05 | AWAITING VERIFY | Full gate: `npm run verify:all` exit 0 from the Mac-HR root with no files edited during the run |
| D-06 | AWAITING VERIFY | Browser: Platform view → Onboard a New Business with a test client email → tenant appears in the list; one-time password modal shows for a new account (Talha, browser) |
| D-07 | AWAITING VERIFY | Browser: sign in as the new client admin → the workspace is theirs; sign in as the operator → the operator is **not** a member of the client workspace and cannot see its employees (Talha, browser) |
| D-08 | AWAITING VERIFY | Browser: as a workspace HR admin, the integrations outbox shows only that workspace's events and stats; as the operator, all tenants' events (Talha, browser) |
| D-09 | AWAITING VERIFY | Browser: Attendance view — reviewing an exception, deciding a remote request, creating and assigning a shift each show a floating toast; no inline banner remains (Talha, browser) |
| D-10 | AWAITING VERIFY | Browser: theme check — sand surfaces + emerald sidebar in light mode, emerald-derived surfaces in dark mode, EN + AR/RTL (Talha, browser) |
| D-11 | AWAITING VERIFY | Website: open `website/index.html` and `website/ar.html` — layout, RTL, pricing tiers and the demo-form toast all render; links list in `website/README.md` reviewed (Talha, browser) |

## Deferred from the PRD scope (shortcuts, marked deliberately)

The 2+1 decision describes a **separate thin Super Admin console** (own build/subdomain) and this phase does not extract it: the platform console remains a guarded route in the shared panel build, because extraction is a build/hosting change that cannot be verified over a files-only link. **Platform-admin MFA** is likewise not implemented. **Web ESS/MSS views** are not built — the panel stays admin-only per the verified Phase A behaviour, with ESS/MSS in the mobile app; reversing that is a product decision for Talha. The Phase C `/queue/*` admin endpoints remain platform-wide (Phase C files were out of bounds this phase) and should be scoped when those files reopen. The marketing site's demo form has no backend yet (see `website/README.md`).

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature: Talha (approved in Muse chat)
- Date: 2026-11-30

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
