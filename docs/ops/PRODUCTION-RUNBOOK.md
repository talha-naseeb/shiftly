# Shiftly — Production Support, Onboarding & Incident Runbook

**Last updated:** 2026-12-01  
**Applies to:** `shiftly-backend` (Render), `web-admin` (Vercel), `shiftly-mobile` (Expo/EAS), `shiftly-db` (Neon PostgreSQL, `aws-eu-central-1`).

---

## 1. Service Topology & Health Probes

| Surface | Host / Platform | Health / Entry |
| --- | --- | --- |
| **Backend API** | Render (`shiftly-backend`, Node 20) | `GET /api/health/live` (Render liveness check) |
| **DB Readiness** | Render → Neon (`ep-falling-hill…`) | `GET /api/health/ready` (returns `200` when DB responds, `503` when unreachable) |
| **Combined Health** | Render | `GET /api/health` (legacy combined status + DB check) |
| **Client & Admin Panel** | Vercel (`https://shiftly-admin-center.vercel.app`) | Single shared web panel; tenant-scoped via workspace membership |
| **Mobile App** | iOS / Android (EAS builds) | Talks to `https://<render-host>/api` |

**Observability flags (Render env vars):**
- `LOG_FORMAT=json` — structured one-JSON-object-per-line HTTP request logs.
- `SENTRY_DSN` — enables 5xx error forwarding via `ErrorTrackingService` (strict no-op if unset).
- `SWAGGER_ENABLED=true` + `SWAGGER_USERNAME` + `SWAGGER_PASSWORD` — enables `/api/docs` behind HTTP Basic auth; fails closed if credentials are missing.
- `REDIS_URL` — enables shared Redis rate-limit counters across instances (degrades to in-process counters on outage).

---

## 2. First Client Onboarding (ZenHR Flow & Privacy Boundary)

Shiftly enforces strict tenant isolation and platform privacy:
1. **Sign in to Platform Super Admin** (`admin@shiftly.app`) in the web panel.
2. **Create the client Workspace** (`Platform Workspaces → New Workspace`):
   - Provide the company name, unique slug, plan, and the **client HR Owner's email**.
   - `POST /platform/workspaces` creates the workspace and the client's `OWNER` account with **zero platform-operator membership**.
3. **Hand off credentials** to the client HR Owner:
   - On first sign-in, the forced password-change flow (`mustChangePassword: true`) requires them to set a private password.
   - The client HR Owner then configures branches, policies, SSO (optional), and adds/imports their own employees.
4. **Privacy rule**: Platform Super Admin never accesses client employee profiles, salaries, payroll runs, or evaluations.

---

## 3. Safe Database Migrations & Backup / Restore

**Hard rules (permanent):**
- **NEVER** run `prisma migrate dev` against production.
- **NEVER** accept a Prisma schema reset (`prisma migrate reset` or drift reset prompts) — it wipes all data.
- **ONLY** use `npx prisma migrate deploy` (already wired into `render.yaml` `startCommand`).

### Pre-deploy migration dry-run (recommended for any schema change)
1. In Neon Console (or MCP), create a temporary branch from `production` (e.g., `dryrun-YYYY-MM-DD`).
2. Run `DATABASE_URL=<branch-pooled> DATABASE_URL_UNPOOLED=<branch-direct> npx prisma migrate deploy` and `npx prisma migrate status`.
3. Confirm `Database schema is up to date!`, then delete the temporary branch.

### Emergency Point-in-Time Restore (Neon)
1. In Neon Console → `shiftly-db` → **Branches**, create a new branch from `production` at the timestamp/LSN *before* the incident.
2. Verify row counts (`Workspace`, `User`, `PayrollRun`, `AttendanceRecord`) on the restored branch.
3. Either promote/swap the connection string in Render (`DATABASE_URL` + `DATABASE_URL_UNPOOLED`) and restart `shiftly-backend`, or restore the `production` branch from the verified point-in-time snapshot.

---

## 4. Incident Triage Playbook

### A. Login or API returns `503 Service Temporarily Unavailable` (`DATABASE_UNAVAILABLE`)
- **Cause:** Backend cannot reach Neon PostgreSQL (compute suspended/timeout, invalid credentials, or network blip).
- **Check:** Hit `GET /api/health/live` (200 = Render process alive) and `GET /api/health/ready` (503 = DB unreachable).
- **Action:** Check Neon Console compute status and Render `DATABASE_URL` / `DATABASE_URL_UNPOOLED` env vars. Never expose raw Prisma errors to users (`HttpExceptionFilter` already sanitizes these).

### B. Render Deploy Fails
- **Check deploy logs** for the failing stage:
  1. *Build stage*: confirm `NODE_VERSION=20`, `npm install --include=dev && npx prisma generate && npm run build`.
  2. *Start / Migrate stage*: check if `DATABASE_URL_UNPOOLED` is set and if a migration failed.
  3. *Boot crash*: confirm `JWT_SECRET` (≥ 32 chars), `DEVICE_KEY_ENCRYPTION_SECRET`, `DATABASE_URL`, and `CORS_ORIGINS` (non-empty, no `*`) are all set.
  4. *Healthcheck*: confirm Render health check path is `/api/health/live`.

### C. Outbox / Notification Jobs Stuck in `DEAD`
- **Check:** Web-admin → Payroll/Operations Queue panel (tenant-scoped) or `GET /api/queue/stats` & `GET /api/queue/jobs?status=DEAD`.
- **Cause:** External transport misconfigured (e.g., `EMAIL_WEBHOOK_URL` unset or returning 5xx).
- **Action:** Fix the transport env var/service, then replay dead jobs via the admin UI **Replay** button (`POST /api/queue/jobs/:id/replay`).

### D. Attendance Punches Showing `FLAGGED` / `UNATTESTED`
- **Expected behavior (Phase B):** Unenrolled handsets or failed HMAC signatures are recorded as `FLAGGED` with an `OPEN` `AttendanceException` (rather than silently dropped).
- **Action:** Have the employee enroll their device in the mobile app; HR reviews and resolves the exception in Attendance → Exceptions.

### E. Suspected Secret Compromise
1. **JWT compromise:** Rotate `JWT_SECRET` in Render (64-byte hex via `openssl rand -hex 64`) and redeploy — immediately invalidates all active access tokens.
2. **Database credential leak:** Rotate the `neondb_owner` password in Neon Console and update `DATABASE_URL` + `DATABASE_URL_UNPOOLED` in Render.
3. **Device KEK (`DEVICE_KEY_ENCRYPTION_SECRET`)**: Rotate only if compromised; note that rotating invalidates existing enrolled device HMAC keys and requires employees to re-enroll their mobile devices.

---

## 5. Production Release Smoke Checklist

Run immediately after every production deploy:
1. `GET /api/health/live` → `200` and `GET /api/health/ready` → `200` (`database: "up"`).
2. `GET /api/docs` → `404` (when `SWAGGER_ENABLED` is unset) or `401` (when enabled with Basic auth).
3. Log in to `https://shiftly-admin-center.vercel.app` as Platform Super Admin (`admin@shiftly.app`) → workspaces list loads with zero console/5xx errors.
4. Log in as a client HR Admin → Dashboard, Employees, Attendance, Leaves, Payroll, and Performance views load cleanly in **EN** and **AR (RTL)**.
5. Log in on mobile as an employee → Dashboard, Attendance status, Leaves, and Performance load cleanly.
6. Confirm CORS rejects an unauthorized origin (e.g., `Origin: https://evil.example`) and allows `https://shiftly-admin-center.vercel.app`.
