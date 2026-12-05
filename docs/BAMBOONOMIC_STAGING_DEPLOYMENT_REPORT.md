# BAMBOONOMIC — STAGING DEPLOYMENT REPORT

**Branch:** `bamboonomic-phase2`  
**Latest Commit:** `23f5ca8`  
**Status:** **BLOCKED — STAGING DEPLOYMENT NOT EXECUTED TO LIVE STAGING** *(Production `bamboochain-official` untouched)*

---

## 1. Pre-Deployment Verification Results
- **Git & Commit:** Verified commit `23f5ca8` (`fix(bamboonomic): disable mock payout (503 ONCHAIN_PAYOUT_DISABLED) and document custom claims sync`) on `bamboonomic-phase2`.
- **Firebase Staging Project:** `npx firebase projects:list` detected separate staging project **`bamboochain-staging`** (Project Number: `939000701036`), distinct from `bamboochain-official`.
- **Vercel Project Link:** `.vercel/project.json` is linked to `sultanbantams-projects/website-yayasan` (`prj_8NIzFGzkX0CObnGRNmmARDYkEdrK`), Vercel CLI authenticated as `sultanbantam`.

---

## 2. Deployment Attempts & Observed Blockers

### Blocker A — Firebase Staging IAM / Firestore API Permission (`bamboochain-staging`)
- **Command Executed:** `npx firebase deploy --only firestore:rules --project bamboochain-staging`
- **Observed Result:** Failed with **HTTP Error 403**:
  `Permission denied to get service [firestore.googleapis.com]` on `https://serviceusage.googleapis.com/v1/projects/bamboochain-staging/services/firestore.googleapis.com`.
- **Cause:** Current Firebase CLI account lacks `serviceusage.services.get` / Firestore Rules deploy permissions on `bamboochain-staging` (or Cloud Firestore API is not yet enabled on `bamboochain-staging`).

### Blocker B — Missing Vercel Preview Environment Variables
- **Command Executed:** `npx vercel env ls preview`
- **Observed Result:** `No Environment Variables found for sultanbantams-projects/website-yayasan`.
- **Missing Staging Variables:**
  - `JWT_SECRET` (Preview)
  - `FIREBASE_SERVICE_ACCOUNT` (Preview — service account JSON for `bamboochain-staging`, **not** `bamboochain-official`)

### Blocker C — Frontend Staging Firebase Config Isolation (**REMEDIATED**)
- **Code Remediation Applied:**
  - `src/firebase/config.js` & `public/firebase-messaging-sw.js` now read strictly from `VITE_FIREBASE_*` environment variables with **zero** hardcoded `bamboochain-official` fallback.
  - `vite.config.js` (`validate-firebase-env`) validates all 6 `VITE_FIREBASE_*` variables at build time and explicitly **blocks** any `VERCEL_ENV=preview` build targeting `bamboochain-official` (`Build blocked: Vercel Preview cannot use production Firebase project bamboochain-official.`).
  - `api/wallet/[action].js` & `api/oauth/token.js` now read `FIREBASE_PROJECT_ID || VITE_FIREBASE_PROJECT_ID`.

---

## 3. Smoke Test & Validation Status
- **Automated Validation (Passed):**
  - Unit & Security Suite (`node --test tests/bamboonomic.test.mjs`): **22/22 passed (`1485.51ms`, 0 failed)**.
  - Firebase Auth & Firestore Emulator (`demo-bamboonomic-staging`): **1/1 passed (`11.62s` test / `13.25s` runner, 0 failed)**.
  - Vite Build (`npm run build`): **Passed (`14.40s`)**.
  - Preview Isolation Guard (`VERCEL_ENV=preview` + `VITE_FIREBASE_PROJECT_ID=bamboochain-official`): **Blocked in `32ms`** as expected.
- **Live Staging Smoke Tests:** Pending Owner Actions (Blockers A & B in `BAMBOONOMIC_STAGING_ENVIRONMENT_SETUP.md`).

---

## 4. Safety Confirmation
- Zero deployments to production (`bamboochain-official` or production Vercel).
- Zero pushes to production branch.
- Zero on-chain BMC transactions executed; Treasury Signer and Stage 2 conversion remain disabled (`503 ONCHAIN_PAYOUT_DISABLED`).
- Zero production user balances modified.

---

## 5. Required Actions to Unblock Staging Deployment
1. **Grant Firebase Staging Permissions & Enable Firestore:** Ensure the deployer account has **Firebase Rules Admin / Service Usage Consumer** (or **Editor/Owner**) on `bamboochain-staging` and enable `firestore.googleapis.com` + Authentication on `bamboochain-staging`.
2. **Configure `src/firebase/config.js` for Environment-Aware Staging:** Read `import.meta.env.VITE_FIREBASE_*` when set so Vercel Preview targets `bamboochain-staging` Web SDK config instead of hardcoded `bamboochain-official`.
3. **Add Vercel Preview Environment Variables:** Set `JWT_SECRET`, `FIREBASE_SERVICE_ACCOUNT` (for `bamboochain-staging`), and `VITE_FIREBASE_*` (for `bamboochain-staging`) in **Vercel Preview** environment.
4. **Re-run Staging Deploy & Smoke Tests:** Deploy `firestore.rules` to `bamboochain-staging`, deploy Vercel Preview, and execute the full smoke test checklist.
