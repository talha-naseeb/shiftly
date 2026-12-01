# Demo Seed — Report (2026-12-01)

**Deliverable:** `backend/prisma/seed-demo.ts` on the Mac (byte-identical to the validated VM copy, diff-verified after upload). Standalone — the existing `prisma/seed.ts` (platform admin) is untouched, and the seed never touches `admin@shiftly.app` or workspace slug `shiftly`.

**Run command (Talha, from `backend/`):** `npx ts-node prisma/seed-demo.ts` — full steps + click-through checklist in `Mac-HR/DEMO-SEED-COMMANDS.txt`.

## Safety properties
- **Local-only guard:** throws unless `DATABASE_URL` contains `localhost`/`127.0.0.1`; also refuses `NODE_ENV=production`. Guard itself test-executed against a fake Neon URL — it refused.
- **Idempotent + non-destructive:** upserts on stable demo keys (slugs `demo-retail`/`demo-logistics`, `*.test` emails, `DRE-###`/`DLG-###` employeeIds, deterministic attendance `clientEventId`s, outbox idempotency keys) and find-then-create guards everywhere else. No deletes, no resets, nothing outside demo data is written.

## Inventory — models covered (of 42 in schema.prisma)
Seeded per business unless noted: Workspace, Subscription, Branch (×2), User (×12), Membership (×12, with reportsTo chains), EmployeeSalaryRecord, EmploymentChange (1 raise story), Shift + ShiftAssignment (all staff), CompanyHoliday (×3), ReimbursementPolicy (×4 categories), IntegrationConfig (EMAIL+PUSH), DeviceRegistration (×2, one per branch), AttendanceDay + AttendanceRecord (11 non-admin people × last 10 Sun–Thu working days × in/out punches; on-time/late mix, ~1 no-show day each, 1 FLAGGED day), AttendanceException (1 OPEN geofence exception), RemoteWorkRequest (1 APPROVED, 1 PENDING), SavedLocation (×1), LeaveBalance (ANNUAL/SICK per person) + LeaveBalanceLedger (ACCRUAL + 1 USAGE), LeaveRequest (×6: 2 PENDING_MANAGER, 1 PENDING_HR, 2 APPROVED, 1 REJECTED), PayrollRun (×1 LOCKED, previous month) + Payslip (×12) + PayrollAdjustment (×1 overtime) + PayrollWpsExport (×1, real sha256 of a synthetic CSV), ReimbursementClaim (×4: PENDING_MANAGER / PENDING_HR / APPROVED-linked-to-run / REJECTED), EmployeeDocument (×6 incl. one EXPIRED id for Phase C alerts, one PENDING_VERIFICATION passport), PerformanceCycle (×1) + PerformanceEvaluation (×11) + PerformanceGoal (COMPANY/TEAM/INDIVIDUAL chain) + PerformanceFeedback (×2: REQUESTED + SUBMITTED), Notification (every user ≥1), OnboardingTask (×3 for the newest joiner), Invite (×1 pending), IntegrationOutboxEvent (×3: 2 DELIVERED, 1 PENDING), AuditLog (×5, spread over the last week).

**Not seeded, deliberately:** AuthSession / AuthIdentity (created by real logins), OfflinePunchQueue (device-generated artefacts), SsoConnection / SsoGroupMapping (no SSO configured locally; empty state is the honest demo), DeviceToken (issued by real devices at login).

## Per-business data
- **Demo Retail Co** (`demo-retail`, BUSINESS_GROWTH): branches Riyadh HQ + Jeddah; performance cycle **SELF_REVIEW** (2 self-reviews submitted, 360: 1 REQUESTED + 1 SUBMITTED).
- **Demo Logistics Co** (`demo-logistics`, ENTERPRISE): branches Riyadh HQ + Dammam; performance cycle **RELEASED** with self/manager/final ratings on all 11 evaluations (employee-visible results exist).
- Payroll math mirrors `common/utils/gosi.util.ts` exactly (SA-2026.1): contributory = min(basic+housing, SAR 45,000); Saudi employee 9.75% / employer 11.75%; non-Saudi employer 2%; run totals = sum of payslips; gross − GOSI employee share = net. One employee per business has 4 overtime hours (basic/240 × 1.5) with a matching PayrollAdjustment.
- Leave types use the DTO string codes (`ANNUAL`, `SICK`) exactly as `leaves.service.ts` does — not the unused Prisma `LeaveType` enum.

## Logins — password for ALL demo users: `Password123!`
| Business | Role | Name | Email |
|---|---|---|---|
| Demo Retail Co | HR_ADMIN (Owner) | Sara Alotaibi | admin@demo-retail.test |
| Demo Retail Co | MANAGER | Khalid Alharbi | khalid.alharbi@demo-retail.test |
| Demo Retail Co | MANAGER | Omar Farouk | omar.farouk@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Noura Alqahtani | noura.alqahtani@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Fahad Alshammari | fahad.alshammari@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Priya Nair | priya.nair@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Ahmed Hassan | ahmed.hassan@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Lama Almutairi | lama.almutairi@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Yusuf Khan | yusuf.khan@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Huda Alrashid | huda.alrashid@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Tariq Aziz | tariq.aziz@demo-retail.test |
| Demo Retail Co | EMPLOYEE | Reem Alotaibi | reem.alotaibi@demo-retail.test |
| Demo Logistics Co | HR_ADMIN (Owner) | Mohammed Alsaud | admin@demo-logistics.test |
| Demo Logistics Co | MANAGER | Ali Rehman | ali.rehman@demo-logistics.test |
| Demo Logistics Co | MANAGER | Fatima Alnuaimi | fatima.alnuaimi@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Imran Sheikh | imran.sheikh@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Abdullah Almalki | abdullah.almalki@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Sara Thomas | sara.thomas@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Hassan Alibrahim | hassan.alibrahim@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Divya Menon | divya.menon@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Waleed Alqarni | waleed.alqarni@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Mona Khalil | mona.khalil@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | Saad Alotaibi | saad.alotaibi@demo-logistics.test |
| Demo Logistics Co | EMPLOYEE | John Mathew | john.mathew@demo-logistics.test |

## Validation — what was and was not verified
- **Verified on the VM:** (1) `tsc --noEmit` clean against enum definitions generated from the real `schema.prisma` (all enum member names + script types checked). (2) **Full execution** of the compiled script against a schema-validating fake Prisma client generated from the real schema (42 models / 38 enums): every create/upsert payload passed field-name, required-field, and enum-value validation for both businesses, end to end, and the credentials table printed. (3) Localhost guard executed against a non-local URL — refused. (4) Mac copy diffed byte-identical to the validated source.
- **NOT verified:** a run against the real generated `@prisma/client` + real Postgres (the VM cannot download Prisma engines — binaries CDN blocked, same wall as Phase G). The first real run is Talha's Step 2; any Prisma-level error there (e.g. a DB constraint the fake cannot model) should be pasted back for a fix.
- Payroll period and attendance dates are computed relative to run day, so the data always looks current.

## Known demo limitations
- DeviceRegistration rows are display records: `secretEncrypted` is a placeholder (the real value needs the platform `DEVICE_KEY_ENCRYPTION_SECRET`), so these devices cannot mint genuine Phase B punch signatures. Seeded punches for the two device carriers per business are marked VERIFIED/`DEVICE_KEY_HMAC` for display; all other punches are UNATTESTED.
- File URLs (documents, receipts) are `https://demo.shiftly.test/...` placeholders — screens render rows/metadata, the files themselves do not exist.
- The business admins hold the OWNER membership (matching Phase D onboarding); their `User.role` is HR_ADMIN.
