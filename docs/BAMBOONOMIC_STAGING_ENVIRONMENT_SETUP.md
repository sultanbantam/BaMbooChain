# BAMBOONOMIC — STAGING ENVIRONMENT SETUP

**Branch:** `bamboonomic-phase2`  
**Firebase Staging Project:** `bamboochain-staging` (Project Number: `939000701036`)  
**Vercel Project:** `sultanbantams-projects/website-yayasan` (`prj_8NIzFGzkX0CObnGRNmmARDYkEdrK`)

---

## 1. Frontend & API Environment Isolation (Implemented)
- **`src/firebase/config.js`:** Removed all hardcoded `bamboochain-official` values. Now reads strictly from `import.meta.env.VITE_FIREBASE_*` and throws if any of the 6 required variables are missing.
- **`vite.config.js` (`validate-firebase-env`):** Validates all 6 `VITE_FIREBASE_*` keys at build time and **blocks** the build if `VERCEL_ENV === 'preview'` attempts to target `bamboochain-official`.
- **`api/wallet/[action].js` & `api/oauth/token.js`:** Removed hardcoded `bamboochain-official` Firestore REST URLs; now read `process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID` (failing closed with `503` in `api/wallet/[action].js` if unset).

---

## 2. Required Vercel Environment Variables (Preview vs Production)
Configure these in **Vercel Project Settings -> Environment Variables** (never commit or print secret values):

| Variable | Environment | Purpose |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | Preview (`bamboochain-staging`) / Production (`bamboochain-official`) | Firebase Web SDK API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Preview / Production | Firebase Auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Preview (`bamboochain-staging`) / Production (`bamboochain-official`) | Target Firebase project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Preview / Production | Firebase Storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Preview / Production | Firebase Cloud Messaging sender ID |
| `VITE_FIREBASE_APP_ID` | Preview / Production | Firebase Web App ID |
| `FIREBASE_PROJECT_ID` | Preview (`bamboochain-staging`) / Production (`bamboochain-official`) | Target Firestore REST project ID for `/api/wallet/*` & `/api/oauth/*` |
| `FIREBASE_SERVICE_ACCOUNT` | Preview (`bamboochain-staging` SA JSON) / Production (`bamboochain-official` SA JSON) | Firebase Admin SDK credentials for `/api/bamboonomic/*` (fails closed `503` if missing) |
| `JWT_SECRET` | Preview (staging secret) / Production (prod secret) | Signs/verifies `/api/wallet/*`, `/api/game/*`, `/api/oauth/*` tokens (fails closed `503` if missing) |

---

## 3. Owner Manual Setup Steps for `bamboochain-staging`
Because the local CLI currently shows `! No authorized accounts` for `firebase login:list` and lacks `serviceusage.services.get` IAM permission on `bamboochain-staging` (`HTTP 403`), the project owner must run:

1. **Authenticate Firebase CLI with Owner/Editor Account:**
   ```bash
   npx firebase login
   ```
2. **Enable Required APIs on `bamboochain-staging` (via Google Cloud CLI or GCP Console):**
   ```bash
   gcloud config set project bamboochain-staging
   gcloud services enable firestore.googleapis.com identitytoolkit.googleapis.com firebaserules.googleapis.com
   ```
   *(And ensure Firestore database `(default)` + Firebase Authentication Email/Google providers are initialized in Firebase Console for `bamboochain-staging`.)*
3. **Deploy `firestore.rules` ONLY to Staging:**
   ```bash
   npx firebase deploy --only firestore:rules --project bamboochain-staging
   ```
4. **Add Staging Env Vars to Vercel Preview:**
   Add all variables from Section 2 for **Preview** using `bamboochain-staging` values (never `bamboochain-official` credentials).
5. **Deploy Vercel Preview (Non-Production):**
   ```bash
   npx vercel --target preview
   ```
