# Phase 15 — Manual Approval Record (G10)

- **Approver**: Talha
- **Date/time**: 2026-11-29T15:45:00+05:00 (drafted by the agent); **APPROVED by Talha on 2026-11-30** (approval given in Muse chat, 2026-11-30T02:36+05:00)
- **Phase**: 15 (G10 — ZenHR+ enterprise hardening: seats, shifts/OT, KSA + UAE EOSB, checklists, payroll anomaly guard, AI copilot)
- **Commit**: 9943cbda886ba302f264d338cd91b9fbcdb95587
- **Build**: Local staging / `development` branch
- **Environment**: local
- **Device**: Chrome & Safari Web Admin, iOS Simulator
- **Automated evidence**: re-verified green as part of `npm run verify:all` on 2026-11-29 (exit 0 at `e9b5cac`); scenario coverage in `backend/test/phase15-zenhr-plus.e2e-spec.ts`
- **Manual checklist**: rows below
- **Open defects**: none recorded; the manual rows were never executed on a signed build
- **Decision**: APPROVED
- **Conditions / notes**: Covers `61b6828` (feature) and `9943cbd` (the UI/validation fix on top), so the later SHA is the one to sign. Nothing in this range is deployed to production. **Approver's written acceptance (Talha, 2026-11-30):** the NOT RUN manual rows (P15-07, P15-08, P15-09) are accepted as deferred manual verification before any production deployment; approval is granted on the automated evidence recorded above. P15-09 (Copilot free-text, finding F4) remains an open product item for Phase D.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| P15-01 | PASS (automated) | Seat limits enforced on invite and conversion paths — `phase15-zenhr-plus.e2e-spec.ts` |
| P15-02 | PASS (automated) | Shift assignment with overtime computed against the configured schedule |
| P15-03 | PASS (automated) | KSA and UAE end-of-service benefit calculations produce their statutory slabs |
| P15-04 | PASS (automated) | Onboarding/offboarding checklists are tenant-scoped and toggle through the admin API |
| P15-05 | PASS (automated) | Payroll anomaly guard blocks an out-of-band run and records the reason |
| P15-06 | PASS (automated) | AI copilot endpoint answers from tenant data only (list query limits + DTO validation from `9943cbd`) |
| P15-07 | NOT RUN | Talha runs one full payroll cycle in the Web Admin against local data and checks the EOSB figures by hand |
| P15-08 | NOT RUN | Shift/OT entry from the mobile app lands correctly in the admin attendance view |
| P15-09 | NOT RUN | Copilot free-text intent behaviour reviewed against finding F4 in the Phase A browser-agent report |

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature: Talha (approved in Muse chat)
- Date: 2026-11-30

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
