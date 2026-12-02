# DOKU Fail-Closed Hardening Report

**Tanggal:** 2 Desember 2026  
**Status Go-Live Production:** **`NO-GO`** *(Pengujian lokal & hardening selesai, namun Production tetap `BLOCKED` sampai kanal DOKU berstatus `ACTIVE`, konfirmasi DOKU lengkap, serta seed & deployment disetujui Owner)*

---

## 1. File yang Berubah

1. [`api/payment/_doku-client.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_doku-client.js)
2. [`.gitignore`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/.gitignore)
3. [`tests/dokuPayment.test.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/tests/dokuPayment.test.mjs)
4. [`tests/paymentEngine.test.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/tests/paymentEngine.test.mjs)
5. [`FINAL_PRE_GO_LIVE_AUDIT.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/FINAL_PRE_GO_LIVE_AUDIT.md)
6. [`DOKU_FAIL_CLOSED_HARDENING_REPORT.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/DOKU_FAIL_CLOSED_HARDENING_REPORT.md)

---

## 2. Perbandingan Perilaku Sebelum & Sesudah

| Aspek | Sebelum Hardening | Sesudah Hardening (Fail-Closed) |
|---|---|---|
| **`DEFAULT_DOKU_ENABLED_CHANNELS`** | `['CREDIT_CARD', 'VIRTUAL_ACCOUNT_BCA']` (otomatis aktif saat env kosong/unset) | `[]` (`Object.freeze([])`) — tidak ada kanal yang aktif otomatis |
| **`DOKU_ENABLED_CHANNELS` kosong / tidak ada / tidak valid** | Fallback ke `['CREDIT_CARD', 'VIRTUAL_ACCOUNT_BCA']` | Menghasilkan `[]`; `createCheckoutPayment` gagal tertutup (`503 DOKU_NO_CHANNELS_ENABLED`) dan tidak memanggil upstream DOKU |
| **Keberadaan API credentials (`DOKU_CLIENT_ID` / `DOKU_SECRET_KEY`)** | Secara efektif mengaktifkan kanal default | Tidak pernah mengaktifkan kanal tanpa `DOKU_ENABLED_CHANNELS` eksplisit & valid |
| **Allowlist & kanal tidak dikenal / SNAP** | Token hasil split `.split(',')` diterima langsung | `filterAllowedDokuChannels` hanya meloloskan kanal Non-SNAP dalam `DOKU_ALLOWED_NON_SNAP_CHANNELS`; kanal di luar allowlist (termasuk SNAP) ditolak |
| **`QRIS`** | Tidak ada di default, namun bisa lolos jika ditulis di `DOKU_ENABLED_CHANNELS` | Diblokir kecuali `DOKU_QRIS_APPROVED === 'true'` (`allowQris: true`) **dan** tercantum eksplisit |
| **Isolasi Sandbox vs Production** | Terpisah di `baseUrl` (`api-sandbox.doku.com` vs `api.doku.com`) | Terpisah di `baseUrl`, `dokuEnv`, dan `enabledChannels` tanpa mutasi global |
| **Secret Hygiene (`.gitignore`)** | Tidak mengabaikan `*firebase-adminsdk*.json` / `*service-account*.json` | Mengabaikan `*firebase-adminsdk*.json`, `*service-account*.json`, `*-credentials.json`, dan `.env.*` (`!.env.example`); kredensial lokal tetap tidak ter-track |

---

## 3. Hasil Pengujian & Verifikasi

| Pemeriksaan | Hasil | Detail |
|---|---|---|
| **Payment Engine, DOKU, Distributed Rate Limiter & Regression Tests** | **PASS (`51/51`)** | `node --test tests/paymentEngine.test.mjs tests/dokuPayment.test.mjs tests/distributedRateLimiter.test.mjs tests/bamboonomic.test.mjs tests/aiProxy.test.mjs` — **51 passed, 0 failed, 0 skipped** |
| **DOKU Fail-Closed Channel Tests** | **PASS** | Memverifikasi: env unset (`[]`), env kosong (`[]`), hanya kanal allowlist yang aktif, kanal non-allowlist/SNAP ditolak, `CREDIT_CARD` & `VIRTUAL_ACCOUNT_BCA` tidak otomatis aktif, `QRIS` nonaktif tanpa `allowQris: true`, dan DOKU Sandbox tetap berjalan normal |
| **Production Build (`npm run build`)** | **PASS** | `vite build` selesai sukses dalam `4.87s` |
| **Vercel Serverless Function Count** | **PASS (`12/12`)** | Tepat **12** file aktif di `api/` (`bamboonomic/[action].js`, `game/reward.js`, `oauth/{authorize,register,token,userinfo}.js`, `payment/[action].js`, `pi/[action].js`, `share.js`, `shipping/rates.js`, `sso/mint-token.js`, `wallet/[action].js`; `api/_utils/*` di-ignore Vercel) |
| **Git Credential Tracking Check** | **PASS** | `git ls-files *firebase-adminsdk* *service-account* *-credentials.json .env .env.*` kosong (0 file ter-track) |

---

## 4. Item yang Masih `BLOCKED` (Alasan Tetap `NO-GO`)

1. **Kanal DOKU Production masih `UPDATING`:** `Virtual Account BCA - Close Amount` (`VIRTUAL_ACCOUNT_BCA` Non-SNAP), `Regular Sale - DOKU` (`CREDIT_CARD`), dan `QRIS` belum `ACTIVE`.
2. **Konfirmasi Resmi DOKU Belum Lengkap:** Notification URL (`https://www.bamboochain.id/api/payment/doku-notification`), kode MCC resmi, dan settlement Production belum memiliki bukti konfirmasi final.
3. **Production Deployment & Seed Belum Dijalankan (sesuai batasan):**
   - Tidak ada penulisan ke Firebase Production (`bamboochain-official`).
   - Tidak ada seed `payment_products` / stok YSNJ.
   - Tidak ada deploy `firestore.rules` Production.
   - Tidak ada perubahan Vercel Production env vars.
   - Tidak ada `vercel deploy --prod` maupun transaksi riil.
