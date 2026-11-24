# BAMBOONOMIC — PHASE 3.1 ADMIN STAGING REPORT

**Branch:** `bamboonomic-phase2`  
**Vercel Preview URL:** `https://website-yayasan-ifrdqmjm3-sultanbantams-projects.vercel.app` (`dpl_2GC9dNd75jYFchxPzZDxwmdXWRLV`)  
**Staging Firebase Project:** `bamboochain-staging` (`939000701036`)  
**Production Safety:** `bamboochain-official` untouched, zero production admin accounts modified

---

## 1. Staging Admin & Custom Claims Provisioning
- Implemented strictly Preview/staging-isolated `POST /api/bamboonomic/staging-bootstrap-admin` in `api/bamboonomic/[action].js` (returns `404` unless `VERCEL_ENV === 'preview'`, `FIREBASE_PROJECT_ID === 'bamboochain-staging'`, and authenticated email ends with `@test.bamboochain.id`).
- Verified live on `bamboochain-staging`:
  1. Provisioned dedicated staging admin account (`p31_admin_*@test.bamboochain.id`) with Firebase Auth Custom Claims `{ admin: true, role: 'admin_yayasan' }` and `users/{uid}` `{ isAdmin: true, role: 'admin_yayasan', bamboonomicRole: 'ADMIN' }`, then cleaned up after test.
  2. Refreshed ID token (`getIdTokenResult(true)`) confirmed `claims.admin === true` and `claims.role === 'admin_yayasan'`.
  3. Live `firestore.rules` `isServerAdmin()` allowed `p31_admin` to query `reward_admin_logs` and denied `p31_user` (`PERMISSION_DENIED`).

---

## 2. Live Admin Endpoint & RBAC Verification Results
| Endpoint | Ordinary User | Staging Admin (`ADMIN`) | Audit Trail / Result |
|---|---|---|---|
| `GET /api/bamboonomic/admin-overview` | `403 Forbidden` (**PASS**) | `200 OK` (**PASS**) | Lists pending events, claims, allocations, ledger, audit logs |
| `POST /api/bamboonomic/admin-verify` | `403 Forbidden` (**PASS**) | `200 VERIFIED` (**PASS**) | Credits `reward_ledger` + writes `EVENT_VERIFIED_AND_CREDITED` log |
| `POST /api/bamboonomic/admin-approve` | `403 Forbidden` (**PASS**) | `503 ONCHAIN_PAYOUT_DISABLED` (**PASS**) | Mock/on-chain payout strictly disabled; claim stays `PENDING` |
| `POST /api/bamboonomic/admin-reverse` | `403 Forbidden` (**PASS**) | `200 REVERSAL` (**PASS**) | Marks original `REVERSED`, adds `REVERSAL` entry + `LEDGER_REVERSAL` log |

---

## 3. Midtrans Notification `503` Separate Investigation
- **Endpoint:** `POST /api/payment/midtrans-notification` -> `503 {"error":"PAYMENT_NOTIFICATION_UNAVAILABLE"}`.
- **Root Cause (`api/payment/_midtrans-notification.js`):** Default handler fails closed with `503` because `createMidtransSandboxNotificationHandler({ serverKey, statusInquiry, webhookRepository })` requires explicit sandbox `statusInquiry` and durable `webhookRepository` injection so unverified webhook calls cannot alter payment state. Real payments remain disabled.
