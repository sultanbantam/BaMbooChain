# BAMBOONOMIC PHASE 2.3 — STAGING & REGRESSION TEST REPORT

## 1. Automated Unit & Integration Tests (`node --test tests/bamboonomic.test.mjs`)
- **Result:** **20/20 passed, 0 failed** (`InMemoryBamboonomicStore`, `ethers.Wallet`, `createMockBlockchainClient`).
- **New Phase 2.3 Coverage:**
  - Event registration (`+1.0` BMC / `+20` pts), attendance (`+0.5` BMC / `+10` pts), organizer (`+5.0` BMC / `+50` pts), and duplicate event reward blocking.
  - Server-side login referral auto-claim (`+0.5` BMC) and second-login deduplication.
  - Server-side validation approval (`submitterReward` + `+0.05` validator commission), ordinary-user rejection (`403`), and double-approval rejection (`409`).

## 2. Frontend Production Build (`npm run build`)
- **Result:** Passed (`exit code 0`).

## 3. Firebase Emulator / Live Staging Status
- `firebase.json` has been created with isolated emulator ports (`auth: 9099`, `firestore: 8080`, `functions: 5001`) pointing to `firestore.rules`.
- **Not Executed Live:** `firebase` CLI (`firebase-tools`) is not installed globally in this environment, and no live staging service account is present. Never pointed at production `bamboochain-official`.
- **To Execute in Staging:** Run `npx firebase-tools emulators:exec --only auth,firestore "node --test tests/bamboonomic.test.mjs"` in an environment with network/npm registry access.
