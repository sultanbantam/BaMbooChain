# BAMBOONOMIC PHASE 2.2 — COMPATIBILITY & REMAINING EXCEPTIONS REPORT

## 1. Preserved Functionality
- Firebase Auth login/registration, `walletAddress` creation (`INTERNAL_ONLY`), `claimDailyCheckin`, `transferBmcSecure`, `approveValidationSecure`, KoDiBa tiers, staking, spending, gifts, daily missions, and Knowledge Library approvals remain functionally compatible.
- `AuthContext.jsx` and `knowledgeService.js` now route `spendBmc`, `stakeBmc`, `joinKodibaTier`, `giftBmc`, `supportFunding`, `openNftPack`, `completeDailyMission`, and `updateKnowledgeStatus` rewards through authenticated `/api/bamboonomic/balance-*` endpoints.

## 2. Remaining Legacy Exceptions (Before Deploying Strict `firestore.rules`)
1. `EventRegistrationModal.jsx` (lines 225, 276) and `EventOrganizerPage.jsx` (line 640) still contain direct `bmcBalance: increment(...)` calls (to be migrated to `ACT15` server-side event verification).
2. `AuthContext.jsx` login referral auto-claim (line 375) and `approveValidation` client-side fallback (lines 1249, 1266) remain for backward compatibility until Cloud Functions & staging `api/bamboonomic` are verified live.

**Action Required Before Production Rules Deployment:** Test all migrated endpoints in Firebase staging/Vercel preview and migrate the remaining 2 legacy client exceptions (`EventRegistrationModal.jsx` / `EventOrganizerPage.jsx` and `AuthContext.jsx` referral auto-claim) before deploying the strict `users.bmcBalance` lock in `firestore.rules`.
