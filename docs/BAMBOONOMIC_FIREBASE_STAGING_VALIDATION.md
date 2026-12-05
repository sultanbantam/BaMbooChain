# BAMBOONOMIC — FIREBASE STAGING VALIDATION PROCEDURE

## Environment Findings
- Production Firebase Project (`src/firebase/config.js`): `bamboochain-official`.
- Local Sandbox Status: Java `21.0.12.1` installed; `firebase` CLI is not installed globally in this environment, and no isolated staging project credentials are present.
- **Safety Rule:** Zero test operations were pointed at production Firestore (`bamboochain-official`).

## Isolated Staging / Emulator Validation Procedure
1. Create or select an isolated Firebase staging project (`firebase use staging`) or install Firebase CLI (`npm i -g firebase-tools`) and start Emulator Suite (`firebase emulators:start --only auth,firestore,functions`).
2. Configure `FIREBASE_SERVICE_ACCOUNT` (staging only) and `JWT_SECRET` in staging environment variables.
3. Verify Firebase ID Token auth against `/api/bamboonomic/summary`.
4. Verify Firestore Rules in Emulator:
   - Confirm client `updateDoc` on `users/{uid}.bmcBalance` and `reward_ledger` fails with `PERMISSION_DENIED`.
   - Confirm legitimate writes on `plantings`, `taxonomies`, `boomboom_trips`, `marketplace_orders` succeed.
5. Verify transactional atomicity, concurrent claim protection, referral deduplication, and legacy `claimDailyCheckin` / `transferBmcSecure` / `approveValidationSecure` compatibility.
