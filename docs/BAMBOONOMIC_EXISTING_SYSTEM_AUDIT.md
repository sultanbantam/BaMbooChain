# BAMBOONOMIC — EXISTING SYSTEM AUDIT (PHASE 0)

**Project:** BaMbooChain / Yayasan Sabumi Nusantara Jaya  
**Domain:** `https://www.bamboochain.id`  
**Android Application ID:** `id.bamboochain.app`  
**Audit Date:** 2026-11-24  
**Mode:** Read-only code & architecture inspection (no production modifications made).

---

## A. Project Architecture and Framework

- **Frontend:** React `^19.2.4` + Vite `^8.0.1` (`package.json`), React Router DOM `^7.13.2` (HashRouter), Zustand `^5.0.13`, TanStack React Query `^5.100.13`, Lucide React, Recharts, Leaflet / React-Leaflet.
- **Mobile Wrapper:** Capacitor `^8.5.3` (`capacitor.config.json`, `appId: "id.bamboochain.app"`, `webDir: "dist"`), with `@capacitor-firebase/authentication` (`skipNativeAuth: false`, Google provider).
- **Backend / Serverless:**
  - **Firebase:** Project `bamboochain-official` (`src/firebase/config.js`) using Firebase Auth, Cloud Firestore, Cloud Storage, Cloud Messaging, and Cloud Functions (`functions/index.js` using `firebase-functions` & `firebase-admin`).
  - **Vercel Serverless Functions (`api/`):** Node.js handlers under `api/oauth/*`, `api/wallet/[action].js`, `api/game/reward.js`, `api/payment/*`, `api/pi/[action].js`, `api/sso/mint-token.js`, `api/shipping/rates.js`.
  - **Standalone Microservices (`services/`):** `services/marketplace-service/` and `services/agri-tech-service/`.
- **Blockchain Tooling:** `ethers` `^6.16.0`, Hardhat `^3.4.2`, `@openzeppelin/contracts` `^5.6.1` (`contracts/`).

---

## B. Existing Authentication Flow

- **Primary Auth:** Firebase Authentication (`src/context/AuthContext.jsx`).
- **Profile Provisioning:** `ensureFirebaseUserProfile(fbUser)` reads/creates `users/{fbUser.uid}` in Firestore using `buildFirebaseUserProfile(fbUser)`.
- **Persistence:** Mirrors authenticated user object into React state and `localStorage` (`yayasan_user`).
- **Android Auth:** Configured in `capacitor.config.json` with `@capacitor-firebase/authentication` (`google.com`), resolving to the same Firebase `uid` and `users/{uid}` Firestore document as web.
- **External OAuth/SSO:** `api/oauth/*` and `api/sso/mint-token.js` issue/verify JWTs (`JWT_SECRET`).

---

## C. Existing User Database and Primary Identifiers

- **Database:** Cloud Firestore (NoSQL document store), collection `users`.
- **Primary Identifier:** Firebase Auth `uid` (`doc(db, "users", fbUser.uid)`), stored as `id` in client state.
- **Key User Fields Observed (`AuthContext.jsx`):**
  - `id`, `name`, `username`, `email`, `phone`, `avatarUrl`, `joinedAt`
  - `walletAddress`, `bmcBalance`, `stakedBalance`
  - `isValidator`, `isAdmin`, `role`, `kycStatus`
  - `transactions` (array of `{ id, type, amount, date, status, description }`)
  - `checkinStreak`, `lastCheckinDate`, `claimedReferrals`, `referredBy` (queried during referral auto-claim)

---

## D. Existing Wallet Creation and Wallet Mapping

- **Custodial / App-Level Address:** On user creation in `buildFirebaseUserProfile`, `walletAddress` is initialized via `createMockWalletAddress()` (random 40-hex-char `0x...` string) in `AuthContext.jsx`.
- **External Web3 Wallet (Optional):** `Web3Context.jsx` supports connecting MetaMask / `window.ethereum` via `BrowserProvider` on BNB Smart Chain (`0x38`).
- **Critical Finding:** There is **no private key or mnemonic storage** for the generated `walletAddress` in `AuthContext.jsx`; internal `bmcBalance` is an off-chain Firestore ledger number, while `Web3Context.jsx` reads on-chain BEP-20 `balanceOf(connectedAddress)` separately.

---

## E. Existing BMC Contract Configuration

- **Contract Address:** `0x812d9709f0A53982606b823Ee61d5CA216F7F9c0` (verified in `src/context/Web3Context.jsx`, `src/pages/TransparencyPage.jsx`, `src/components/Footer.jsx`, `src/pages/MembershipPage.jsx`).
- **Network:** BNB Smart Chain (Chain ID `56` / `0x38`, native currency `BNB`, explorer `https://bscscan.com`).
- **RPCs (`Web3Context.jsx`):** `https://rpc.ankr.com/bsc`, `https://bsc-rpc.publicnode.com`, `https://bsc.meowrpc.com`, `https://binance.nodereal.io`.
- **ABI Usage:** Read-only ERC-20/BEP-20 methods (`balanceOf`, `decimals`, `symbol`, `name`, `totalSupply`).

---

## F. Existing Blockchain Service and Transaction Process

- **On-Chain Reads:** `Web3Context.jsx` and `TransparencyPage.jsx` use `ethers` (`JsonRpcProvider` / `BrowserProvider`) to query `BMC_CONTRACT_ADDRESS`.
- **Off-Chain Internal Transfers:** `AuthContext.jsx` (`transferBmc`) calls Firebase Callable Function `transferBmcSecure` (`functions/index.js`), which executes a Firestore `runTransaction` decrementing sender `bmcBalance` and incrementing receiver `bmcBalance` by matching `walletAddress`.
- **On-Chain Treasury Payouts:** **Not yet implemented** in `functions/index.js` or `api/`. No server-side BSC private key or automated BEP-20 `transfer()` exists in the audited backend.

---

## G. Existing Airdrop and Reward Implementation

1. **Daily Check-in (`functions/index.js` -> `claimDailyCheckin`):** Server-side Firestore transaction awarding `0.001`–`0.010` BMC/day (`type: 'Earn'`), guarded by `lastCheckinDate` (WIB).
2. **Validation Consensus (`functions/index.js` -> `approveValidationSecure`):** Server-side Firestore transaction triggered by Admin (`username === 'admin_yayasan'`) or staked Validator (`isValidator && stakedBalance >= 10`) approving items in `validations` (KYC, Articles, Knowledge, Plantings) and crediting `bmcBalance`.
3. **Locked vs. Available Balance (`AuthContext.jsx`):** `calculateLockedBalance(user)` sums `transactions` with `type === 'Earn'` (capped at `bmcBalance`) as locked until KYC verified + staking >= 10 BMC (or top-up).
4. **Client-Side Direct Increments (`AuthContext.jsx`, `knowledgeService.js`):** Some actions (`completeDailyMission`, `giftBmc`, `supportFunding`, `knowledgeService.js` approval) update `users/{id}.bmcBalance` directly from the client SDK.
5. **BoomBoom Rewards (`src/services/boomboom/rewardEngine.js`, `boomboomStore.js`):** Separate local/pilot reward ledger (`boomboom_rewards`).

---

## H. Existing Referral System

- Implemented in `AuthContext.jsx` (lines 310–386): on login, queries `users` for accounts referencing the user's username/code, plus a `localStorage` demo fallback (`demo_pending_referrals`), and credits `+0.5` BMC per new referral into `bmcBalance` and `claimedReferrals`.
- **Risk:** Auto-claim runs on the client (`updateDoc` from browser) and includes a `localStorage` demo fallback, which is vulnerable to client manipulation if not moved to a server-side Cloud Function/API.

---

## I. Existing Admin Roles and Permissions

- **Frontend Admin Check (`AuthContext.jsx` -> `isUserAdminAccount`):** Checks `role` (`admin_yayasan`, `admin`, `superadmin`, `owner`), `isAdmin === true`, and specific usernames/emails (`admin_yayasan`, `sultanbantam`, `albantani`, `sultanbantam@gmail.com`).
- **Backend Validator/Admin Check (`functions/index.js` -> `approveValidationSecure`):** Checks `validatorData.username === 'admin_yayasan'` OR `(validatorData.isValidator && validatorData.stakedBalance >= 10)`.
- **Gap:** No separation between **Reviewer**, **Reward Manager**, and **Treasury** roles on the backend, and `AdminPortalPage.jsx` / `ValidatorDashboardPage.jsx` rely on client-side checks for several operations.

---

## J. Existing Modules That Can Generate Contribution Events

All 17 target activity categories map to existing modules in `src/pages/`:

| ID | Activity | Existing Module(s) |
|---|---|---|
| ACT01 | Account registration & wallet onboarding | `AuthContext.jsx`, `LoginPage.jsx`, `AuthModal.jsx` |
| ACT02 | Android ecosystem activation | `capacitor.config.json` (`id.bamboochain.app`), `AuthContext.jsx` |
| ACT03 | Referral | `AuthContext.jsx`, `ProfilePage.jsx` |
| ACT04 | KoDiBa membership | `src/pages/kodiba/KoDiBaPage.jsx`, `AuthContext.jsx` (`joinKodibaTier`) |
| ACT05 | Bamboo database contribution | `src/pages/bambupedia/KnowledgePage.jsx`, `TaxonomyAnalysis.jsx`, `knowledgeService.js` |
| ACT06 | Bamboo planting, maintenance & harvesting | `src/pages/bambupedia/Tracker.jsx`, `Plant.jsx`, `Maintain.jsx`, `Harvest.jsx`, `BambupediaContext.jsx` |
| ACT07 | Articles, learning materials & Bamboo Academy | `src/pages/bamboochain/AcademyPage.jsx`, `functions/index.js` |
| ACT08 | WaniPiro bamboo product valuation | `src/pages/WanipiroPage.jsx`, `src/utils/wanipiroService.js` |
| ACT09 | bambuNUSA marketplace | `src/pages/bambunusa/*`, `MarketplaceContext.jsx`, `services/marketplace-service/` |
| ACT10 | Partnership & collaboration | `src/pages/PartnersPage.jsx`, `src/pages/ProjectsPage.jsx` |
| ACT11 | Job vacancy & product requirement listings | `src/pages/CareersPage.jsx` |
| ACT12 | Subscribe, like, comments, gifts & emojis | `src/components/SocialInteractions.jsx`, `CommunityPage.jsx`, `AuthContext.jsx` (`giftBmc`) |
| ACT13 | User status & platform interactions | `src/pages/ProfilePage.jsx`, `CommunityPage.jsx` |
| ACT14 | Bamboo plantation potential land data | `src/pages/PlantationPage.jsx` |
| ACT15 | Events creation & participation | `src/pages/EventOrganizerPage.jsx`, `EventsPage.jsx` |
| ACT16 | Volunteer activities | `src/pages/VolunteersPage.jsx`, `VolunteerDetailPage.jsx` |
| ACT17 | Bamboo architectural designs | `src/pages/BuildPage.jsx`, `src/data/designs.js` |

---

## K. Existing API Endpoints and Database Tables Relevant to Rewards

- **Cloud Functions (`functions/index.js`):** `claimDailyCheckin`, `transferBmcSecure`, `approveValidationSecure`.
- **Vercel API (`api/`):**
  - `GET /api/wallet/balance` & `POST /api/wallet/pay` (`api/wallet/[action].js`)
  - `POST /api/game/reward` (`api/game/reward.js` — currently returns mock response with commented-out Firestore update)
- **Firestore Collections:** `users`, `validations`, `knowledge_items`, `articles`, `plantings`, `maintenances`, `harvests`, `utilizations`, `cultivations`, `taxonomies`, `boomboom_rewards`.

---

## L. Potential Conflicts, Duplicate Functionality, and Data Integrity Risks

1. **Floating-Point Accounting:** `bmcBalance` uses JS `parseFloat` / `Number` with `increment(amount)`, risking floating-point drift. Bamboonomic must use integer micro-units (e.g., `1 BMC = 1_000_000` micro-BMC or string-formatted fixed decimals) in its ledger.
2. **Client-Side Balance Mutations:** Direct `updateDoc` calls on `users/{id}.bmcBalance` from frontend (`AuthContext.jsx`, `knowledgeService.js`) bypass server-side budget and cap enforcement.
3. **Fallback JWT Secret:** `api/wallet/[action].js` and `api/game/reward.js` fall back to `'fallback_bamboochain_secret_key_123'` if `JWT_SECRET` is unset.
4. **No Firestore Rules File Found in Root:** `firestore.rules` was not present at repository root during audit; server-side enforcement via Cloud Functions / Admin SDK is mandatory.
5. **Dual Reward Systems:** `boomboom_rewards` and `users.transactions` operate independently; Bamboonomic must unify via idempotency keys so the same event cannot be paid twice.

---

## M. Recommended Integration Points

1. **Identity:** Always key Bamboonomic records by Firebase Auth `uid` (`users/{uid}`) and existing `walletAddress`.
2. **Server-Side Ledger & Budget Engine:** Implement Bamboonomic collections (`reward_programs`, `reward_activity_types`, `reward_events`, `reward_scores`, `reward_allocations`, `reward_ledger`, `reward_claims`, `reward_payouts`, `reward_rules`, `reward_admin_logs`) in Firestore, mutated via authenticated server endpoints / Cloud Functions.
3. **Adapter Layer:** Create `src/services/bamboonomic/` (event adapter + dashboard data service) and `api/bamboonomic/` (authenticated serverless endpoints using `api/_utils/firebaseAdmin.js` or Firebase ID token verification) without altering existing `AuthContext.jsx` login, `Web3Context.jsx` contract reads, or `functions/index.js` existing callables.
4. **UI Integration:** Add Bamboonomic User Dashboard tab/section into existing `TokenWalletPage.jsx` / `MembershipPage.jsx` (or dedicated route `/bamboonomic` linked from navigation & wallet) and Admin Bamboonomic management into `AdminPortalPage.jsx`.

---

## N. Files That Must Not Be Modified (or Only Extended Non-Destructively)

- `src/context/Web3Context.jsx` (keep `BMC_CONTRACT_ADDRESS = '0x812d9709f0A53982606b823Ee61d5CA216F7F9c0'` and BSC RPC config intact)
- `src/firebase/config.js`
- `capacitor.config.json` (`id.bamboochain.app`)
- `functions/index.js` existing `claimDailyCheckin`, `transferBmcSecure`, `approveValidationSecure` behavior
- Existing `AuthContext.jsx` login, registration, `spendBmc`, `stakeBmc`, `joinKodibaTier` contracts

---

## O. Required Changes and Migration Risks

- **Zero-Destruction Additive Migration:** Only add new `reward_*` Firestore collections; never overwrite `users.walletAddress`, `users.bmcBalance`, `users.transactions`, or `validations`.
- **Reconciliation:** Existing `users.bmcBalance` remains the live user balance; newly approved Bamboonomic claims credit `users.bmcBalance` atomically inside a Firestore transaction while recording an immutable `reward_ledger` and `reward_claims` entry.
- **On-Chain Distribution:** Keep on-chain BSC `transfer()` disabled (`DRY_RUN` / `PENDING_TREASURY_SIGNER`) until a dedicated, HSM/multisig-backed treasury signer is configured and authorized.
