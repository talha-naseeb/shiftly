# Phase B — Approval Record: Attendance Integrity (Device Attestation)

- **Approver**: Talha
- **Date/time**: 2026-11-29T15:45:00+05:00 (drafted by the agent); **APPROVED by Talha on 2026-11-30** (approval given in Muse chat, 2026-11-30T02:36+05:00)
- **Phase**: B — attendance device attestation, replay protection, signed offline sync
- **Commit**: e9b5cacd8a48d47e0736b9b0ff5a13527a44454c
- **Build**: Local `development` branch, local Postgres only (`localhost:5432`, db `shiftly` / `macqhr_test`)
- **Environment**: local
- **Device**: iOS Simulator + physical Android handset, Chrome / Safari Web Admin
- **Automated evidence**: `npm run verify:all` exit 0 on 2026-11-29 after `e9b5cac` — mobile typecheck + harness 77/77 (incl. the new HMAC / canonicalizer / offline-sync cases); backend 24 suites 187/187 unit + 15 suites 108/108 isolated-DB E2E (incl. the 9 new `phase-b-attestation.e2e-spec.ts` scenarios), clean `nest build`; web-admin 12 files 62/62 + `vite build`
- **Manual checklist**: rows below (PRD-next-phases.md §Phase B)
- **Open defects**: Play Integrity / App Attest remote verification is **not** implemented — see "Deferred from the PRD scope"
- **Decision**: APPROVED
- **Conditions / notes**: Drafted for Talha's mobile verification. Nothing here is deployed; the mobile and web clients still point at the local backend and the production database is untouched. **Approver's written acceptance (Talha, 2026-11-30):** the NOT RUN manual rows (ATT-10, ATT-11, ATT-12) are accepted as deferred on-device verification, to be executed by Talha before any production deployment; ATT-13 (Play Integrity / App Attest) stays deferred per the scope note below. Approval is granted on the automated evidence recorded above.

## Commits covered

| SHA | Change |
|---|---|
| `6c8a2fe` | `feat(phase-b)` backend: `DeviceRegistration` model + migration, AES-256-GCM-encrypted device key under `DEVICE_KEY_ENCRYPTION_SECRET`, per-punch HMAC-SHA256 verify ladder (unenrolled / revoked / forged / stale / replayed), `attestationStatus` on every record, replay rejected **before** the check-in state machine runs, `POST /attendance/devices/register`, `GET /attendance/devices/mine`, `POST /attendance/devices/revoke`, and `/attendance/offline-sync` re-enabled through the same verification path with a 72-hour staleness window |
| `e9b5cac` | `feat(phase-b)` mobile + admin: RFC 2104 HMAC over an injected SHA-256 (`punchSignature.ts`), device key in SecureStore (`deviceKey.ts`), real signed offline queue persisted across restarts (`offlinePunchStorage.ts`), live GPS used for break punches instead of hardcoded Riyadh coordinates, fabricated Wi-Fi/BLE/root/biometric telemetry removed from `useLocationSecurity`, honest queue copy, and the per-punch attestation badge + Layer 7 row in the Web Admin attendance drawer |

## What the implementation actually guarantees

A punch carries `deviceId` + `punchSignature` = HMAC-SHA256(device enrolment secret, canonical payload). The server recomputes it, so coordinates, timestamp, branch and event id cannot be edited after signing without the signature failing. The secret is stored only as a SHA-256 hash plus an AES-256-GCM ciphertext (key = `DEVICE_KEY_ENCRYPTION_SECRET`) and is returned exactly once at enrolment. `clientEventId` is unique per `(userId, clientEventId)`, so a replayed queue entry returns `409` and writes no record.

Client-declared `isMockLocation` / `isDeviceRooted` / `biometricVerified` are **signals, not proof**: they FLAG the record and raise a `CLIENT_TRUST_SIGNAL` exception instead of hard-blocking it, because a modified client can simply omit them.

## Executed checklist

| Test ID | Result | Evidence |
|---|---|---|
| ATT-01 | PASS (automated) | Only a matching device signature yields `attestationStatus: VERIFIED`; the stored row keeps `secretHash` + `secretEncrypted` and never the secret — `backend/test/phase-b-attestation.e2e-spec.ts` |
| ATT-02 | PASS (automated) | Unenrolled handset → `FLAGGED` + `ATTESTATION_UNATTESTED` flag + OPEN `UNATTESTED_PUNCH` (MEDIUM) exception |
| ATT-03 | PASS (automated) | Forged signature and coordinates changed after signing → `FAILED` + `ATTESTATION_FAILED` (HIGH) exception |
| ATT-04 | PASS (automated) | Replayed `clientEventId` → `409`, exactly one attendance record, `ATTENDANCE_PUNCH_REPLAY_REJECTED` audit entry |
| ATT-05 | PASS (automated) | Rooted handset with a valid signature still records the punch as `FLAGGED` with `CLIENT_TRUST_SIGNAL`, never silently `VERIFIED` |
| ATT-06 | PASS (automated) | Revoking a device (`POST /attendance/devices/revoke`) makes the next punch `FAILED` with "revoked"; `GET /attendance/devices/mine` leaks no secret |
| ATT-07 | PASS (automated) | A 6-hour-old signed punch syncs through `/attendance/offline-sync` (`wasOfflineSynced: true`) while the same timestamp submitted live returns `400`; an unsigned queue item syncs as `UNATTESTED` rather than being dropped |
| ATT-08 | PASS (automated) | Another employee's `deviceId` cannot attest this user's punch |
| ATT-09 | PASS (automated) | Device HMAC matches Node `createHmac` byte-for-byte and the canonical payload format is pinned against the backend source — `src/__tests__/macqhr.test.ts` TC-4.0–TC-4.3 |
| ATT-10 | NOT RUN | Physical Android + iPhone: genuine punch passes, and a rooted / emulator / modified-client punch is flagged (Talha, on device) |
| ATT-11 | NOT RUN | Offline flight-mode punch → force-kill the app → relaunch → Sync Now delivers it and the queue entry disappears (Talha, on device) |
| ATT-12 | NOT RUN | HR reviews a flagged punch and its exception in the Web Admin attendance drawer, Layer 7 row visible (Talha, browser) |
| ATT-13 | NOT RUN | Play Integrity (Android) / App Attest (iOS) verdict required on punch — **not implemented**, see below |

## Deferred from the PRD scope (shortcut, marked deliberately)

The PRD asks for Play Integrity / App Attest / DeviceCheck verdicts. Those need a Google Cloud project with the Play Console integrity API enabled, an Apple Team ID, and store-signed builds — none of which exist locally, and the verifiers cannot be exercised from a development build. Implementing them here would have been unverifiable code. Phase B therefore ships a device key the server can actually check, with the provider recorded per punch as `DEVICE_KEY_HMAC` so a later `PROVIDER` column value (e.g. `PLAY_INTEGRITY`) slots into the same ladder without a migration. Until then a determined attacker with the enrolled secret can still forge a punch; they cannot forge one from a handset that never enrolled.

## Sign-off

I confirm that the commit above matches the build I tested, that every P0 case for this phase passed, and that any P1 failure is listed above with my written acceptance.

- Signature: Talha (approved in Muse chat)
- Date: 2026-11-30

## Post-gate change rule

Any new commit invalidates this record. Re-run the affected checklist and create a new gate for the new SHA.
