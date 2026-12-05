# BAMBOONOMIC — PRODUCTION DEPLOYMENT RUNBOOK (STAGE 1)

**Target:** `bamboochain-official` + Vercel Production (`website-yayasan`)  
**Scope:** Stage 1 Internal Reward Wallet ONLY (`503 ONCHAIN_PAYOUT_DISABLED` enforced)

---

## Phase A — Pre-Deployment Backup & Secrets Setup
1. **Backup Firestore Production (`bamboochain-official`):**
   - Export `users`, `validations`, `plantings`, `community_events`, `event_registrations`, `event_attendance` to a dedicated GCS backup bucket via GCP Console or `gcloud firestore export`.
   - Export/save the current live `firestore.rules` from Firebase Console Rules History.
2. **Configure Vercel Production Environment Variables (`website-yayasan` -> Production):**
   - Add the 6 `bamboochain-official` Web SDK variables: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`.
   - Add a 64+ char cryptographically random `JWT_SECRET` for Production.
   - Verify `FIREBASE_PROJECT_ID` (`bamboochain-official`), `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` are valid (or set `FIREBASE_SERVICE_ACCOUNT`).

## Phase B — Admin Custom Claims & Firestore Rules
3. **Sync Firebase Auth Custom Claims (Out-of-Band Admin Script):**
   - Authenticate `gcloud` / `firebase login` as `bamboochain-official` owner.
   - Query verified admin UIDs in `users` (`isAdmin == true` or `role == 'admin_yayasan'`), confirm UID list manually, and set `{ ...(existingClaims), admin: true, role: 'admin_yayasan' }` via `admin.auth().setCustomUserClaims`.
   - Instruct production admins to sign out and sign back in to refresh their ID token.
4. **Deploy Firestore Rules to `bamboochain-official`:**
   ```bash
   npx firebase deploy --only firestore:rules --project bamboochain-official
   ```

## Phase C — Stage 1 Application Activation & Verification
5. **Merge & Deploy Production (`bamboonomic-phase2` -> Production branch / `npx vercel --prod`):**
   - Confirm build completes cleanly (`validate-firebase-env` passes for `bamboochain-official`).
6. **Post-Deploy Verification (Non-Destructive Smoke Tests):**
   - Confirm `GET /api/bamboonomic/runtime-health` returns `404` (Production guard active).
   - Confirm `GET /api/bamboonomic/summary` (no token) returns `401` (Firebase Admin configured).
   - Confirm `GET /api/wallet/balance` (no token) returns `401` (`JWT_SECRET` configured).
   - Confirm `POST /api/bamboonomic/admin-approve` as admin returns `503 ONCHAIN_PAYOUT_DISABLED`.
   - Confirm existing user `bmcBalance` and `walletAddress` are unchanged.

## Phase D — Monitoring, Incident Response & Transaction Audit
- **Monitoring:** Watch Vercel Function logs for `500`/`503` spikes, `401`/`403` bursts, and Firestore quota/latency.
- **Transaction Audit:** Periodically reconcile `users/{uid}.bmcBalance` against `reward_ledger` (`CREDIT` - `REVERSAL` - `CLAIM_DEBIT`) and `reward_admin_logs` via `BamboonomicAdminPanel`.
- **Incident Response:** On anomalous reward minting or abuse, immediately pause affected `activity_type` (`active: false` or `allocated_micro_bmc: 0` via `admin-allocations`), reverse fraudulent entries via `admin-reverse`, and follow `BAMBOONOMIC_ROLLBACK_PLAN.md`.
