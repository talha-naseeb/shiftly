# E2E Fixes Report — verify-run failures + re-test leftovers

Date: 2026-12-01 (~03:45 PKT) · Working tree only — nothing committed, no migrations.
Trigger: Talha's verify run — unit 293/293 PASS, backend build PASS, e2e 116/118 with 2 failures, both side-effects of the journey-fixes batch. Plus 3 leftovers confirmed by the journey re-test.
Validation: every edit read back on the Mac post-edit; strict per-file TS syntax check run on local copies (remaining diagnostics are the usual pre-existing single-file artifacts — unresolved imports / jest globals / missing `experimentalDecorators` flag in the ad-hoc check — none in the edited code). **The full e2e re-run is Talha's.**

---

## Failure 1 — ADM-02 payroll summary returned 0 — CODE fixed, test untouched

**Root cause.** `backend/src/modules/payroll/payroll-run.service.ts`, `getCompanyPayrollSummary` (was lines 564–605). The journey fix made it always resolve the period and return the stored run's totals, but its no-run fallback returned hard zeroes. ADM-02's fixture workspace has 4 salaried users and no stored run for the current month, so `totals.totalGrossSar` came back 0 (test line 134 expects > 0).

**Fix — run-or-projection.** The stored-run path is unchanged (a run in ANY state — PREPARED / REVIEWED / LOCKED — still returns its snapshotted totals via `formatPayrollRunResponse`, which is what fixed the dashboard-vs-Payroll disagreement). Only the no-run fallback changed: instead of zeroes it now runs the **live salary projection** — the exact projection logic that existed before the journey fix (recovered verbatim from the Phase E copy of this file): active workspace members via ACTIVE memberships, per-employee basic + housing + transport, `calculateSaudiGosi` with the period's resolved rule set (`resolvePayrollRuleSet(period)`), gross = basic+housing+transport, net = gross − GOSI employee share, returned in the same summary shape (`currency`, `totalEmployees`, `totals{…}`). This matches the Payroll page in both worlds, because the Payroll page itself previews a projection when no run exists.

**Files changed:** `backend/src/modules/payroll/payroll-run.service.ts` (1 edit, the fallback block only). **No test change.**

## Failure 2 — GC-02 dead job invisible to the HR token — the TEST was wrong, code upheld

**Investigation (evidence).**
- The test (`backend/test/phase-c-queue.e2e-spec.ts`) enqueues via the shared helper with `payloadJson: { test: true }` — **no workspace attribution**.
- Workspace attribution for outbox rows comes from the payload: migration `20261130120000_outbox_workspace_scope/migration.sql` adds `IntegrationOutboxEvent.workspaceId` plus a trigger that stamps the column from `payloadJson.workspaceId` when it names a real workspace. The migration's own header states the Phase A rule: *"Rows whose payload carries no workspaceId keep NULL and stay visible to the platform operator only… unattributed rows are invisible to workspace-scoped admin queries."*
- The HR fixture user IS workspace-bound: `test/utils/fixtures.ts` `createUser` upserts an ACTIVE membership in the shared default workspace (`macquires`), and login sessions resolve to it. So the controller's scope for `hrToken` is that workspace's id, and the NULL-workspace job is correctly filtered out of both the list and replay (`queue.controller.ts` `outboxScope` / `list` / `replay`, working as Talha ordered).

**Verdict: the test contradicted the tenant-isolation rule; the code is correct.** Changing the code to let tenant admins see/replay unattributed (potentially other tenants') jobs would have re-opened the exact leak the journey fix closed.

**Minimal test fix (FLAGGED — test change).** GC-02 only: the DLQ job is now enqueued directly via `queue.enqueue({...})` with `payloadJson: { test: true, workspaceId: workspace.id }`, where `workspace = await ensureDefaultWorkspace(testPrisma)` (new import from `./utils/fixtures`). A comment in the test explains why. Everything else in GC-02 — backoff timing, DEAD at maxAttempts, list assertion, replay to PENDING/0 attempts, drain to DELIVERED — is byte-for-byte unchanged, and no assertion was weakened. GC-01/03/04/05 untouched (GC-04 calls `queue.stats()` with no argument, which stays platform-wide at the service level; GC-05's stats assertions still hold — see Leftover 3).

**Files changed:** `backend/test/phase-c-queue.e2e-spec.ts` (import + GC-02 enqueue block).

## Leftover 3 — Queue summary counts were global — FIXED

**Root cause.** `GET /queue/stats` (`queue.controller.ts`) called `OutboxQueueService.stats()` with no filter; the service's `groupBy` had no `where`. The journey batch had deliberately left it as a flagged residue; the re-test showed a tenant panel reading "Delivered 10 · Dead 8" over a 1-job list.

**Fix.** Same scoping as the jobs list, via the existing `outboxScope()` helper:
- `backend/src/modules/queue/outbox-queue.service.ts` — `stats(workspaceId?)` now passes `where: workspaceId ? { workspaceId } : undefined` to the `groupBy`. No argument = platform-wide (GC-04's soak assertion unaffected).
- `backend/src/modules/queue/queue.controller.ts` — `stats()` now takes `@CurrentUser()`: platform admin → global counts; tenant → their workspace's counts; no workspace context → all-zero counts (fail closed). `settings`, `workerEnabled`, `registeredProviders` are still merged in as before, so the panel and GC-05 keep working.

## Leftover 4 — DEAD job showed a "Next retry" time — FIXED (frontend)

**Root cause.** `web-admin/src/components/payroll/PayrollToolsSection.tsx`: the "Next retry: {job.runAt}" line rendered unconditionally for every listed job, and the list contains DEAD jobs (attempts exhausted — `runAt` is just the stale backoff timestamp `markFailure` last wrote).

**Fix.** The line is now wrapped in `{job.status !== 'DEAD' && (…)}` — FAILED jobs that will actually retry keep the display; DEAD jobs no longer show a retry that will never happen. Frontend-only, as briefed.

## Leftover 5 — Branch card spacing — FIXED

**Root cause.** `web-admin/src/components/BranchesView.tsx` card header/meta used bare JSX text/expression sequences — `{b.code} • {b.city}` (line 230) and `{count} {label} •{' '}` (line 257) — whose spaces sit in JSX text nodes that collapse in the rendered/extracted text ("RUH-NEW•Riyadh", "1staff assigned•" in both journey runs).

**Fix.** Both spots now build the text as a single template string, the same pattern as the earlier "150 meters" fix, so the spaces live inside one string literal: `` {`${b.code} • ${b.city}`} `` and `` {`${b.activeEmployeesCount} ${isArabic ? 'موظف مسجل' : 'staff assigned'} • `} `` (the trailing "• " precedes the existing "present" figure). EN/AR branching preserved.

---

## Files changed (6)

| File | Items |
|---|---|
| `backend/src/modules/payroll/payroll-run.service.ts` | F1 |
| `backend/test/phase-c-queue.e2e-spec.ts` | F2 (test — flagged above) |
| `backend/src/modules/queue/outbox-queue.service.ts` | L3 |
| `backend/src/modules/queue/queue.controller.ts` | L3 |
| `web-admin/src/components/payroll/PayrollToolsSection.tsx` | L4 |
| `web-admin/src/components/BranchesView.tsx` | L5 |

## Commit command (do NOT run yet — run after the earlier batches, in Talha's terminal)

```bash
cd /Users/talhajutt/Desktop/Mac-HR && git add backend/src/modules/payroll/payroll-run.service.ts backend/test/phase-c-queue.e2e-spec.ts backend/src/modules/queue/outbox-queue.service.ts backend/src/modules/queue/queue.controller.ts web-admin/src/components/payroll/PayrollToolsSection.tsx web-admin/src/components/BranchesView.tsx docs/qa/e2e-fixes-report.md && git commit -m "fix: payroll summary run-or-projection fallback, queue stats tenant scoping, e2e alignment"
```

Expected on re-run: ADM-02 green via the projection (4 salaried fixtures, gross > 0), GC-02 green via the workspace-attributed job, GC-04/GC-05 unaffected, and Journey Test Co's queue panel counts matching its own job list.
