# Vercel Preview Final Checklist (`bamboonomic-phase2`)

**Tujuan:** Memastikan deployment Vercel Preview berjalan di lingkungan **Sandbox & Staging** yang terisolasi penuh dari Production (`bamboochain-official` / `bamboochain.id`).

---

## 1. Environment Variables Vercel Preview (Wajib Terverifikasi di Vercel Dashboard)

| Variable | Nilai Wajib untuk Preview | Catatan Keamanan |
|---|---|---|
| **`DOKU_ENV`** | `sandbox` | Wajib `sandbox` (mengarah ke `https://api-sandbox.doku.com`). |
| **`DOKU_CLIENT_ID` & `DOKU_SECRET_KEY`** | Kredensial **DOKU Sandbox** | Jangan gunakan kredensial Production di Preview; jangan cetak ke log. |
| **`DOKU_ENABLED_CHANNELS`** | Kanal Sandbox eksplisit (mis. `VIRTUAL_ACCOUNT_BCA`) | `_doku-client.js` fail-closed: jika kosong/unset, checkout mengembalikan `503 DOKU_NO_CHANNELS_ENABLED`. |
| **`MIDTRANS_IS_PRODUCTION` / Server Key** | **Sandbox** (`false` / Sandbox key) | Uji Midtrans existing hanya menggunakan Sandbox. |
| **`FIREBASE_*` / Service Account** | Project **`bamboochain-staging`** | Jangan arahkan Preview ke `bamboochain-official`. |

---

## 2. Endpoint, Webhook, & Serverless Function Guard

- **Vercel Serverless Functions:** **12/12** (`api/bamboonomic/[action].js`, `api/game/reward.js`, `api/oauth/{authorize,register,token,userinfo}.js`, `api/payment/[action].js`, `api/pi/[action].js`, `api/share.js`, `api/shipping/rates.js`, `api/sso/mint-token.js`, `api/wallet/[action].js`).
- **Webhook Endpoint Preview:** `https://<preview-url>/api/payment/doku-notification` (dan `midtrans-notification`), dengan raw `Buffer` body parser disabled pada `api/payment/[action].js`.
- **Callback URL:** Dinamis mengikuti `origin` Preview (`https://<preview-url>/...`) untuk redirect pasca-checkout.

---

## 3. Verifikasi Kompatibilitas Modul di Preview

- [ ] **Bamboonomic:** 17 aktivitas, wallet, referral, stake/KoDiBa normal.
- [ ] **Midtrans Existing:** Charge & notification Sandbox normal.
- [ ] **DOKU Payment Engine:** Order creation, DOKU Sandbox checkout, webhook HMAC, idempotency, fulfillment 1x, Payment History, dan distributed rate limiter (`12/min` UID, `24/min` IP) normal.
- [ ] **Marketplace UMKM & YSNJ:** UMKM CRUD tetap berjalan; produk non-YSNJ terblokir di DOKU engine (`403` / non-eligible).
- [ ] **Events, Cibarani, Academy, B2B Pre-Order:** Nominal server-side tepat; `PO-PBL-03` tersembunyi/ditolak; `<1 m³` ditolak.
- [ ] **BoomBoom:** Tetap `422 NEEDS_PRICING_CONFIG`.
- [ ] **Free Modules:** Tetap gratis tanpa paywall.
