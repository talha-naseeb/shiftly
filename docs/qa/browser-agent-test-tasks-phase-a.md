# Shiftly / MacqHR — Phase A Browser-Agent Test Tasks

For: Talha's browser agent, testing the LOCAL setup only. Nothing here touches production.
Date: 2026-11-29

## Before you start (prerequisites)
- Backend running locally: `backend/` → `npm run start:dev` (API on http://localhost:4000)
- Web-admin running via Vite dev server: **http://localhost:3001** (do NOT test the dist build or any deployed URL)
- Backend is connected to the LOCAL `shiftly` database (localhost:5432) — verify in TablePlus
- Seeded platform admin: `admin@shiftly.app` with the dev seed password from `backend/prisma/seed.ts` (override with `SHIFTLY_ADMIN_EMAIL` / `SHIFTLY_ADMIN_PASSWORD` in `backend/.env`)
- Record for every task: PASS or FAIL, the exact error text if any, browser console errors, and failed network requests (status + URL)

## Setup task (needed for the isolation tests)
- S1. Register a second company (Tenant B): use the web-admin register flow with a NEW email, workspace name "Test Company B". Inside Tenant B, add one employee: "Tenant B Employee", note their employee ID.
- S2. In the seeded `shiftly` workspace (Tenant A), add one employee: "Tenant A Employee", note their employee ID.
- Expected: both workspaces exist, each with its own employee. Keep both accounts' credentials for the tests below.

## A. Login & session
1. Login with the seeded admin → lands inside the panel (platform/workspaces view), no errors in console.
2. Login with a wrong password → inline red message "Invalid email or password." — NO raw/technical error text anywhere on the page.
3. Login with a non-existent email → same clean "Invalid email or password." message.
4. Refresh the page while logged in → still logged in, same workspace.
5. Log out → back at the login screen; opening a protected page URL directly (e.g. the employees page) redirects to login.

## B. Tenant isolation — the core Phase A tests
6. As Tenant A admin: Employees list shows ONLY Tenant A people. "Tenant B Employee" must NOT appear (also try searching the name and the email — zero results).
7. As Tenant A admin: open the Tenant B employee's detail by changing the ID in the URL/address to Tenant B's employee ID → must show 404 / not found / access denied, with NO Tenant B data visible.
8. Switch to Tenant B admin: Employees list shows ONLY Tenant B people; repeat tests 6–7 in reverse (Tenant A's employee must not be visible or reachable).
9. Directory / colleagues view in each workspace → only that workspace's people.
10. Audit Logs view in Tenant A → no entries belonging to Tenant B.
11. Documents view in each workspace → only that workspace's documents; a document link/ID from the other workspace must not open.
12. Leaves, Claims, Attendance views in each workspace → only that workspace's records; nothing from the other company.

## C. Module smoke tests (as Tenant A / seeded admin)
For each: page loads, data renders, no console errors, no 5xx network calls.
13. Overview / dashboard.
14. Employees: add a new employee → appears in the list; edit them → change saved; open the deactivate dialog → cancel works.
15. Branches: list loads; add a branch → appears.
16. Attendance view: loads with records/calendar, date navigation works.
17. Leaves view: list loads; open one request → detail shows.
18. Payroll view: loads; a payroll run page/period opens without errors.
19. Claims view: list loads.
20. Platform / Workspaces view (platform admin): workspace list loads, both workspaces (shiftly + Test Company B) visible here — this is the ONLY place both should be visible together.
21. Copilot: open the Copilot modal → it loads and accepts a question.

## D. Role / permission negative checks
22. Log in as the Tenant A employee (non-admin): admin-only pages (Payroll, Audit Logs, Platform) are NOT in the navigation.
23. As that employee, paste an admin page URL directly → access denied / redirected, no admin data shown.

## E. Language & theme
24. Switch the panel to Arabic → layout flips to RTL, text renders, no overlapping/broken layout on Overview, Employees, and Leaves pages.
25. Switch back to English → layout returns to LTR correctly.
26. Toggle dark mode → Overview, Employees, and the login screen render correctly (readable text, no invisible elements). Toggle back to light.

## F. Error handling (optional — do last, needs backend restart after)
27. Stop the backend, then try to log in → a floating toast "The service is temporarily unavailable. Please try again in a moment." — and NO raw error (nothing mentioning Prisma, database server addresses, or stack traces). Restart the backend and confirm login works again.

## G. Platform admin separation (added 2026-11-29 — Talha's rule: platform admin sees businesses + their admin accounts ONLY, never employee data or salaries)
28. As the platform admin (admin@shiftly.app, NOT switched into any workspace): open the Platform / Workspaces view → it must show ONLY workspace name, owner name + email, plan, seats used/purchased, and status. No employee lists, no salary figures anywhere.
29. As the platform admin: try to open a client workspace's Employees or Payroll data without being a member of that workspace → must be blocked (403 / not found / no data). Report exactly what happens.
30. Onboarding check: when a new business is created for a client, the CLIENT's admin (their email) must end up as that workspace's owner/admin — the platform admin must NOT appear as a member/owner inside the client's workspace, and must not gain access to its employees by having created it.

## Reporting back
For each numbered task: PASS/FAIL + evidence (screenshot or the exact message). Any FAIL must include: task number, steps taken, expected vs actual, console errors, and the failing network request (method, URL, status). Do not attempt to fix anything — report only.
