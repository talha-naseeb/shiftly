# Phase H — Security Pass, Dependency Audit & Production Readiness Report

**Date:** 2026-12-01  
**Branch:** `development`  
**Scope:** Phase H Step 1 (per `docs/prd/PRD-next-phases.md` §Phase H) — security configuration review, secret hygiene scan, dependency audit across mobile/backend/web-admin, and pre-launch checklists (secrets rotation, Render/Neon pre-deploy, backup/restore drill).

---

## 1. Security Configuration Audit (Codebase)

| Control | Status | Evidence / Notes |
| --- | --- | --- |
| **HTTP Security Headers (Helmet)** | PASS | `helmet()` enabled globally in `backend/src/bootstrap/configure-app.ts` (bypassed only for `/api/docs`). |
| **Input Validation** | PASS | Global `ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`. |
| **Request Body Size Limits** | PASS | `json` and `urlencoded` parsers capped at `100kb`; oversized payloads normalized to HTTP `413`. |
| **CORS Allowlist** | FIXED | `resolveCorsOrigins()` fails closed in `production` (refuses empty or `*`). **Finding fixed:** `render.yaml` previously included `http://localhost:5173,http://localhost:8081` in production `CORS_ORIGINS`; stripped to `https://shiftly-admin-center.vercel.app` only. |
| **Production Secrets Fail-Closed** | PASS | `backend/src/config/configuration.ts` refuses to boot in `production` without `JWT_SECRET` (≥ 32 chars), `DATABASE_URL`, and `DEVICE_KEY_ENCRYPTION_SECRET`. |
| **Swagger Docs in Production** | PASS | `backend/src/bootstrap/swagger-auth.ts` disables docs by default in `production`; opt-in requires `SWAGGER_ENABLED=true` AND both `SWAGGER_USERNAME` + `SWAGGER_PASSWORD`, verified via `crypto.timingSafeEqual`. |
| **Tracked Secrets / `.env` Scan** | PASS | `git ls-files` confirms only `.env.example` files are tracked. Regex scan across all tracked files found zero AWS, OpenAI, GitHub, Neon DB credentials, or private keys. |
| **Error Leakage** | PASS | `HttpExceptionFilter` strips internal/Prisma messages for 5xx responses and logs them server-side only (Phase A/E). |
| **Rate Limiting** | PASS | `@nestjs/throttler` active globally with optional Redis backing (`REDIS_URL`) and in-process fallback. |
| **Flaky E2E Test Fix** | FIXED | `backend/test/phase-b-attestation.e2e-spec.ts:136` checked `honest.endsWith('f')` before replacing the *first* character (~5.8% flake rate); fixed to `honest.startsWith('f')`. |

---

## 2. Dependency Audit Summary

Non-breaking `npm audit fix` was applied across all three packages (with `@nestjs/common` explicitly pinned at `10.4.22` after `npm audit fix` attempted to downgrade it to `10.4.15` which re-introduced `GHSA-cj7v-w2c7-cp7c`).

| Package | Before (`--omit=dev`) | After (`--omit=dev`) | Action Taken & Risk Notes |
| --- | --- | --- | --- |
| **Web-Admin** (`web-admin/`) | 1 high (`follow-redirects`) | **0 vulnerabilities** | Fixed `follow-redirects`. Remaining 6 advisories are dev-only (`vitest`/`tinypool`/`esbuild`), not shipped in `dist/`. |
| **Mobile** (root) | 1 critical (`cross-spawn`), 3 moderate (`minimatch`) | **0 critical**, 3 moderate | Fixed `cross-spawn` (`7.1.2`). Remaining `minimatch` is transitive inside `@expo/fingerprint` (build-time only; fix would force breaking downgrade to `expo@52`). |
| **Backend** (`backend/`) | 1 critical dev (`cross-spawn`), 12 prod (5 mod, 7 high) | **0 critical**, 12 prod (5 mod, 7 high) | Fixed `cross-spawn` (`7.1.2`) and `qs` (`6.14.3`), pinned `@nestjs/common@10.4.22`. Remaining 12 prod advisories (`@nestjs/core`, `body-parser`, `multer`, `js-yaml`, `lodash`, `file-type`, `qs`) require a breaking NestJS v10 → v12 major upgrade. |

### Accepted Residual Risk (Backend NestJS v10 → v12 Deferred Post-Launch)
- **`body-parser` (`<=1.20.8`)**: `configureApp` passes a valid `'100kb'` limit string (mitigates invalid-limit DoS).
- **`js-yaml` (`<=4.3.1`)**: Only used by `@nestjs/swagger`, which is **disabled in production**.
- **`multer` (`<=2.4.0`)**: No unauthenticated public multipart upload routes exist; all upload endpoints require JWT authentication and workspace scoping.
- **`lodash` (`<=4.17.23`)**: Used internally by `@nestjs/config` / `@nestjs/swagger`; user input is never passed to `_.template`, `_.unset`, `_.omit`, or `_.pullAt`.
- **Follow-up**: Schedule a dedicated NestJS v11/v12 upgrade branch after launch.

---

## 3. Secrets Rotation Checklist (Before Production Launch)

Complete these in the **Render**, **Neon**, and **Vercel** dashboards (never commit secret values to git):

- [ ] **Neon PostgreSQL**: Rotate the `production` branch DB role password; update `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) in Render.
- [ ] **JWT_SECRET**: Generate a fresh 64-byte random hex string (`openssl rand -hex 64`) in Render (invalidates any pre-launch tokens).
- [ ] **DEVICE_KEY_ENCRYPTION_SECRET**: Confirm Render has a persisted 64-byte random hex value (`openssl rand -hex 64`). *Warning: rotating this after real devices enroll invalidates existing device HMAC keys — set once cleanly before first client onboarding.*
- [ ] **Platform Admin Password**: Verify `admin@shiftly.app` in production uses a strong unique password stored in your password manager (not any local dev/demo password).
- [ ] **Optional Integrations**: If enabling `SENTRY_DSN`, `REDIS_URL`, `SWAGGER_USERNAME`/`SWAGGER_PASSWORD`, or `EMAIL_WEBHOOK_URL`, provision fresh production credentials in Render.

---

## 4. Pre-Deploy Infrastructure & Backup Drill Checklist

- [ ] **Render Dashboard (`E-10`)**:
  - Confirm `DATABASE_URL` and `DATABASE_URL_UNPOOLED` are populated in `shiftly-backend`.
  - Inspect the 11 Nov deploy failure logs to confirm the failure stage (build vs. migrate vs. healthcheck).
  - Verify `CORS_ORIGINS` matches `https://shiftly-admin-center.vercel.app` (and any custom domain you attach).
- [x] **Neon Backup / Restore Drill (Completed 2026-12-01)**:
  - Project: `shiftly-db` (`purple-dawn-06957669`, `aws-eu-central-1`, PostgreSQL 18).
  - Branched `drill-restore-2026-12-01` (`br-raspy-sea-b9pkeyvv`) from `production` (`br-twilight-leaf-b9wbasr0`) at LSN `0/6A7DED8` — ready in ~7s.
  - Verified `_prisma_migrations`: **13 applied migrations** (through `20261128140000_phase_a_tenant_isolation`, 0 rolled-back/failed). **5 migrations** (Phases B, C, D outbox, G performance) are pending for the next `prisma migrate deploy`.
  - Verified core table counts on restored branch: `Workspace=1`, `User=1`, `Branch=0`, `PayrollRun=0`, `LeaveRequest=0`, `AttendanceRecord=0`.
  - **Migration dry-run (PASS)**: Ran `npx prisma migrate deploy` + `npx prisma migrate status` against `drill-restore-2026-12-01` (PostgreSQL 18). All 5 pending migrations (`20261129120000_phase_b_device_attestation`, `20261129154000_phase_c_outbox_queue`, `20261129162000_phase_c_email_push_providers`, `20261130120000_outbox_workspace_scope`, `20261201120000_phase_g_performance`) applied cleanly — `18 migrations found`, `Database schema is up to date!`.
  - **Hardening note**: `production` branch currently has `protected: false` and 6h history retention (`21600s`) — enable **Protected Branch** in Neon Console before onboarding clients.
  - **Cleanup**: Deleted temporary branch `drill-restore-2026-12-01` (`br-raspy-sea-b9pkeyvv`); `production` untouched.
- [ ] **Production Migration Check**:
  - Confirm `startCommand` in `render.yaml` runs `npx prisma migrate deploy && npm run start:prod` (never `migrate dev`, never reset).
- [x] **Deferred Manual Checks Verified Locally (2026-12-01, `NODE_ENV=production` on `backend/dist/src/main.js`)**:
  - `E-07` (**PASS**): `GET /api/health` → `200` (`database: "up"`), `GET /api/health/live` → `200` (`status: "ok"`), `GET /api/health/ready` → `200` (`status: "ready"`, `database: "up"`).
  - `E-08` (**PASS**): `SWAGGER_ENABLED=true` without credentials → `/api/docs` returned `404` (fails closed). With `SWAGGER_USERNAME`/`SWAGGER_PASSWORD` → `/api/docs` returned `401` (`WWW-Authenticate: Basic realm="Shiftly API Docs"`) unauthenticated, and `/api/docs-json` returned `200` with valid Basic auth.
  - `E-11` (**PASS**): `LOG_FORMAT=json` emitted parseable single-line JSON request logs (`{"context":"HTTP","requestId":"...","method":"GET","path":"/api/health/live","statusCode":200,...}`).
- [ ] **Remaining Manual Checks**:
  - `GG-08` / `GG-09`: Performance review cycle click-through + peer visibility check (web-admin + mobile).
  - Production smoke suite (see `docs/ops/PRODUCTION-RUNBOOK.md` §5) after deploying to Render/Vercel.
