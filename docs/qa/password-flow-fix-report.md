# Password-Flow Fix — Forced Password Change + Platform Route Guard + Audit Logs Owner-Only

Date: 2026-12-01 · Scope: web-admin + one backend controller + one e2e spec · Status: working tree only, NOT committed

## The bugs

**Bug 1 — Client owners could never complete first sign-in (the platform handover was broken).**
Every client Owner created via Platform Tenants receives a one-time temporary password with `mustChangePassword: true`. The backend is correct and complete: `PasswordChangeGuard` answers `403 { code: 'PASSWORD_CHANGE_REQUIRED' }` on every endpoint except `POST /api/auth/change-password`. But the web-admin treated that exact 403 as a session expiry — the response interceptor in `client.ts` cleared the stored session and fired `SESSION_EXPIRED_EVENT`, bouncing the user to the login page under a false "Session Expired" banner. The dashboard flashed for a second, then closed back to login. There was also no change-password UI anywhere in web-admin, and the session type didn't even carry `mustChangePassword` — so even a willing user had no way through.

**Bug 2 — Non-operators could land on the Platform Tenants view.**
The active tab is restored from the URL. A tab left at `/platform` from a platform-admin session kept that route for the next sign-in: a client Owner (`isPlatformAdmin: false`) mounted the platform view, fired its API, and saw the backend's "Platform operator privileges are required to access tenant management." error. The Sidebar hid the nav item, but the route itself was unguarded.

## Per-file changes

### `web-admin/src/api/adminSession.ts`
- `UserSession.user` gains `mustChangePassword?: boolean`.
- New event constant next to `SESSION_EXPIRED_EVENT`: `PASSWORD_CHANGE_REQUIRED_EVENT = 'macq:password-change-required'`.

### `web-admin/src/api/client.ts`
- **Interceptor split:** a `403` with `code === 'PASSWORD_CHANGE_REQUIRED'` no longer clears the session and no longer fires `SESSION_EXPIRED_EVENT`. It fires `PASSWORD_CHANGE_REQUIRED_EVENT` instead (after the same stale-token guard the 401 path uses, so a superseded request can't trigger it). Genuine `401`s keep the exact previous expiry behaviour; plain `403`s without the code are untouched.
- `/auth/change-password` added to the interceptor's auth-endpoint exclusions, so a wrong-current-password `401` from that call surfaces as a form error instead of nuking the session.
- Login session construction extracted to `buildSession()` (used by `loginAdmin`); because it assigns the response's `user` object wholesale and the backend's public user includes `mustChangePassword`, the flag is now persisted into the stored session at login.
- New `changeAdminPassword(currentPassword, newPassword)`: POSTs `/auth/change-password`, builds + stores the fresh session exactly as login does (the endpoint revokes old sessions and returns fresh tokens with `mustChangePassword` cleared). A `401` is mapped to "Your current password is incorrect. Please try again."; `400`s surface the server's message (e.g. new == current).

### `web-admin/src/components/ChangePasswordScreen.tsx` (NEW)
A full screen in `AdminLoginScreen`'s exact visual language (same page shell, header theme/language controls, centred card, `ShiftlyLogo`, footer). Heading "Set your new password"; copy explains the temporary password must be replaced, with the signed-in email shown. Fields: Current / New / Confirm password, each with the same show-hide eye toggle as login. Client-side validation mirrors the backend DTO (`ChangePasswordDto`): current required, new password minimum 8 characters, plus new ≠ current and confirm-match checks. Submit calls `changeAdminPassword`; success hands the fresh session to the app (gate lifts automatically); errors render inline via `StateNotice`, service-unavailability via the floating `Toast` — the same split the login screen uses. A "Not your account? Sign out" action clears the session back to login.

### `web-admin/src/App.tsx`
- **Password gate:** after the `!session` login branch, if `session.user.mustChangePassword` is true — or the `PASSWORD_CHANGE_REQUIRED_EVENT` listener has fired (defensive path for any session stored before this fix) — the app renders `ChangePasswordScreen` instead of the main app. The user is authenticated throughout; this is not the login screen. On success the fresh session replaces state and the gate lifts.
- **Platform route guard, resolved at route-resolution time:** the active tab is restored from the URL, so on every session change (sign-in, session restore) — and on any later transition into the `platform` tab (e.g. popstate) — a render-time check compares an access key (`userId : isPlatformAdmin : tabIsPlatform`). If the tab is `platform` and `session.user.isPlatformAdmin !== true`, the tab is reset to `overview` and the URL is `replaceState`d to the dashboard path *during render*, i.e. before anything commits: the platform view never mounts, its API calls never fire, no spinner, no error toast — the first rendered view for a non-operator is the dashboard, as if `/platform` was never requested. A platform admin restoring `/platform` is completely untouched. As belt-and-braces, the mount condition itself is also gated: `{currentTab === 'platform' && isPlatformAdmin && <PlatformWorkspacesView … />}`. (`loadRouteData` already skips `platform` — the view owns its requests — so blocking the mount blocks all platform traffic.)

## Additional item 1 — Platform route guard (instant, pre-render)

Covered by the App.tsx guard described above. Talha's requirement was explicit — *"it should instantly come back on dashboard"* — so the check resolves at route-resolution time (render-time state adjustment keyed on session + tab), not in an effect inside the platform component: no flash of the platform page, no spinner, no platform API call, no error toast. The first rendered view for a non-operator is the dashboard, full stop. The Sidebar already hid the nav item; the route itself is now guarded too, and the URL is `replaceState`d so Back doesn't return to `/platform`.

## Additional item 2 — Audit logs are platform-owner-only (product decision, 2026-12-01)

Talha reversed the previous model: audit logs no longer belong to client workspaces at all, even where the plan carries the `audit` entitlement. Only the platform owner reads them.

### Backend — `backend/src/modules/audit-logs/audit-logs.controller.ts`
- `@UseGuards(PlatformAdminGuard)` added at controller level (the existing guard, `User.isPlatformAdmin`), covering both read endpoints: `GET /audit-logs` and `GET /audit-logs/http`. A client workspace admin — even OWNER role, even with the `audit` entitlement — now gets `403 "Platform operator privileges are required."`. The per-handler `RolesGuard` (HR_ADMIN/SUPER_ADMIN) is unchanged and still applies first.
- **Audit writing is untouched.** `AuditService.record` and every call site stay exactly as they are — events keep being recorded for all workspaces; only reads are restricted. The service (`findPaginated`, workspace-scoped) is unchanged: the platform owner reading the view still sees the current workspace's logs, as before. No cross-tenant audit browser was built (explicitly out of scope).

### Web-admin
- `web-admin/src/components/Sidebar.tsx`: the Audit Logs item now renders only for `isPlatformAdmin` sessions, using the exact conditional-spread pattern the Platform Tenants item already used.
- `web-admin/src/App.tsx`: the instant pre-render route guard now treats **`logs` as a second operator-only tab** alongside `platform` (one shared `onOperatorOnlyTab` check), and the `AuditLogsView` mount condition is gated on `isPlatformAdmin` as belt-and-braces. A non-operator resolving to the logs route lands on the dashboard with no flash, no API call, no error.

### Tests — `backend/test/admin-console.e2e-spec.ts` (updated, flagged per instructions)
This spec asserted the OLD rule (workspace HR reads audit logs), so it was updated minimally to the new one:
- The spec's `superAdmin` fixture user now carries `isPlatformAdmin: true` (it models the platform operator) and a `superToken` is logged in.
- ADM-03's audit read-back (BRANCH_CREATED) now reads on the operator token.
- ADM-09 is retitled "audit logs are platform-operator-only": it asserts the HR token now gets **403**, the operator token gets **200** with the workspace's entries (total > 0), and DELETE still 404s.
- `backend/test/phase-a-tenant-isolation.e2e-spec.ts` was checked and needs **no edit**: its list-endpoint sweep accepts 403 among valid outcomes, and the two audit routes simply move from "readable 200" to 403 — far inside its ≥25-readable threshold across ~45 routes. Its audit-row leak assertions still hold (a 403 body contains no tenant ids). The `audit-logs.service.spec.ts` unit spec tests the service directly and is unaffected.
- **Conscious residue:** the `audit` flag remains in plan entitlements (`AdminWorkspaceEntitlements.audit`, backend `getEntitlementsForPlan`) exactly as before — plans still carry it; it simply no longer grants any client read access. Removing it from plans is a separate product decision, not done here.

## Gate logic (summary)

```
no session                                   → AdminLoginScreen (unchanged)
session && (user.mustChangePassword
            || PASSWORD_CHANGE_REQUIRED seen) → ChangePasswordScreen
session && tab in {'platform','logs'}
            && !user.isPlatformAdmin          → tab resolved to 'overview' during render;
                                                the guarded view never mounts
otherwise                                     → main app (unchanged)
```

Backend, independent of the UI: `GET /audit-logs` and `GET /audit-logs/http` additionally require `PlatformAdminGuard` — a client token gets 403 even if it reaches the API directly.

## Verification

- Every edit read back on the Mac (the read is ground truth); `App.tsx`, `client.ts`, `adminSession.ts` re-uploaded and grep-checked — single declarations, consistent references, no duplicates.
- TypeScript syntax check (compiler `transpileModule` with diagnostics) over all eight changed files (the four above plus `Sidebar.tsx`, `audit-logs.controller.ts`, `admin-console.e2e-spec.ts`, and the final `App.tsx`): **zero errors**.
- Manual type review against the real types: `AdminTab` includes `'overview'`/`'platform'` (router.ts `VALID_TABS`); `pathForTab('overview', slug)` → `/<slug>/dashboard`; the new screen reuses the exact props `AdminLoginScreen` already uses for `Button`, `StateNotice`, `Toast`, `ShiftlyLogo`, and the form-control classes; backend DTO rules read directly from `backend/src/modules/auth/dto/change-password.dto.ts` (new password `MinLength(8)`).
- NOT run: full `tsc --noEmit` / production build and a live browser login test — those are Talha's `npm run verify:all` plus his live test: sign in as `owner@demo.com` with the temporary password → change-password screen (no bounce, no "Session Expired") → set a new password → lands in the app; in a tab left at `/platform`, sign in as the same owner → lands directly on the dashboard; as the same owner, no Audit Logs item in the sidebar and `/logs` resolves straight to the dashboard, while `admin@shiftly.app` keeps the Audit Logs view working.

## Commit (one commit, after the Phase G / QA-fix / wizard commits)

```
cd /Users/talhajutt/Desktop/Mac-HR
git add web-admin/src/api/adminSession.ts web-admin/src/api/client.ts web-admin/src/App.tsx web-admin/src/components/ChangePasswordScreen.tsx web-admin/src/components/Sidebar.tsx backend/src/modules/audit-logs/audit-logs.controller.ts backend/test/admin-console.e2e-spec.ts docs/qa/password-flow-fix-report.md
git commit -m "fix: forced password-change flow, platform route guard, audit logs platform-owner-only"
```
