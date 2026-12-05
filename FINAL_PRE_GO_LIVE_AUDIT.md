# Final Pre-Go-Live Audit — BaMbooChain DOKU Payment Engine

**Tanggal Audit:** 2 Desember 2026  
**Target Production:** `https://www.bamboochain.id` & Firebase `bamboochain-official`  
**Mode Audit:** Read-Only Verification (tanpa write/seed Firebase Production, tanpa deploy Firestore Rules, tanpa `vercel deploy --prod`, tanpa transaksi riil)

---

## 1. Executive Summary

- **Keputusan Rekomendasi:** **NO-GO** *(Belum siap Go-Live Production saat ini)*
- **Alasan Utama NO-GO:**
  1. **Kanal Pembayaran DOKU Production Belum `ACTIVE` (Blocker Kritis):** `Virtual Account BCA - Close Amount` (`VIRTUAL_ACCOUNT_BCA`), `Regular Sale - DOKU` (`CREDIT_CARD`), dan `QRIS` di DOKU Back Office Production masih berstatus **`UPDATING`**.
  2. **Konfirmasi Resmi DOKU Belum Terbukti (Blocker Kritis):** Verifikasi Notification URL `https://www.bamboochain.id/api/payment/doku-notification` pada kanal aktif, kode MCC yang disetujui, serta konfigurasi settlement DOKU Production belum memiliki bukti konfirmasi final.
  3. **Deployment & Seed Production Belum Dieksekusi (`BLOCKED` sesuai batasan):** `firestore.rules` belum di-deploy ke `bamboochain-official`, draft katalog [`production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json) belum di-seed ke Production, dan `vercel deploy --prod` belum dijalankan.
- **Perbaikan Hardening Selesai (PASS):** [`_doku-client.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_doku-client.js) kini **fail-closed** (`DEFAULT_DOKU_ENABLED_CHANNELS = []`, menolak `DOKU_ENABLED_CHANNELS` kosong/unset/tidak valid dengan `503 DOKU_NO_CHANNELS_ENABLED`, memblokir `QRIS` tanpa approval dan menolak `SNAP`) serta [`.gitignore`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/.gitignore) telah diperbarui.
- **Kesiapan Teknis Lokal (PASS):** Seluruh **51/51 unit & regression tests** lulus, `npm run build` sukses (`4.87s`), jumlah Vercel Serverless Functions tepat **12** (memenuhi batas maksimal 12), katalog draft sesuai keputusan Owner, dan `BoomBoom` tetap `NEEDS_PRICING_CONFIG`.

---

## 2. Daftar Modul & Status Kesiapan

| Modul | Status Teknis Kode & Draft | Status Kesiapan Production | Catatan Audit |
|---|---|---|---|
| **Marketplace (Existing & YSNJ)** | **PASS** | **BLOCKED (Seed & DOKU)** | Integrasi existing Midtrans/DOKU Marketplace dipertahankan. Draft [`production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json) menyiapkan **1** produk YSNJ (`ETkLTAtROgItmo4YBSwI`, `vendor: "admin_yayasan"`, `merchantType: "ysnj"`, Rp100.000/`bibit`, `stock: 50000`). **40** produk merchant/non-YSNJ lain tidak diubah. |
| **Events & Event Organizer** | **PASS** | **BLOCKED (Rules & DOKU)** | Fallback `community_events` (`EjZLrmeM7AjALZaZGJ8K`, Rp650.000) tervalidasi server-side; menunggu `firestore.rules` & kanal DOKU `ACTIVE`. |
| **Cibarani Booking (`PKG-WEEKEND-01`)** | **PASS** | **BLOCKED (Seed & DOKU)** | Draft: Rp1.000.000/`person`, `isActive: true`. Belum di-seed ke `bamboochain-official`. |
| **Cibarani Products** | **PASS** | **BLOCKED (Seed & DOKU)** | Draft: `PRD-MADU-ODENG` (Rp300.000/`bottle`), `PRD-GULA-AREN` (Rp50.000/`kg`), `PRD-PUPUK-GUANO` (Rp75.000/`sack`), `PRD-BAMBU-BATANG` (Rp50.000/`culm`), semua `isActive: true`. Belum di-seed ke `bamboochain-official`. |
| **BaMbooChain Academy** | **PASS** | **BLOCKED (Seed & DOKU)** | Draft: `0UPyJYSQGsHiUAgTbHRp` (Rp500.000), `1` (Rp1.000.000), `2` (Rp2.000.000), `3` (Rp3.000.000) per `person`, `academy_enrollments` idempoten 1x saat `PAID`. Materi & deskripsi di [`AcademyPage.jsx`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/src/pages/bamboochain/AcademyPage.jsx) tidak diubah. |
| **B2B Pre-Order** | **PASS** | **BLOCKED (Seed & DOKU)** | `PO-BBB-01` (Rp10.000.000/`m3`, `minOrder: 1`, `checkoutEnabled: true`, `isActive: true`) & `PO-BAK-02` (Rp20.000.000/`m3`, `minOrder: 1`, `checkoutEnabled: true`, `isActive: true`). `PO-PBL-03` (`priceIdr: null`, `minOrder: null`, `checkoutEnabled: false`, `isActive: false`) diblokir backend & disembunyikan di [`PreOrderPage.jsx`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/src/pages/bamboochain/PreOrderPage.jsx). |
| **BoomBoom** | **PASS** | **BLOCKED (`NEEDS_PRICING_CONFIG`)** | Tetap mengembalikan `422 NEEDS_PRICING_CONFIG`; checkout tidak dibuka sebelum tarif & aturan perhitungan disetujui Owner. |
| **BMC, KoDiBa, Midtrans, Modul Gratis** | **PASS** | **PASS** | Tidak diubah dan tetap terlindungi. |

---

## 3. Daftar Channel Pembayaran DOKU & Status Aktivasi

| Layanan DOKU Back Office | Channel Code API | Status DOKU Production | Dukungan Kode Saat Ini | Kesiapan Go-Live |
|---|---|---|---|---|
| **Accept Order** | — *(fitur penerimaan order)* | **`ACTIVE`** | Didukung | **PASS** (bukan payment channel mandiri) |
| **Virtual Account BCA - Close Amount** | `VIRTUAL_ACCOUNT_BCA` *(Non-SNAP)* | **`UPDATING`** *(2 Des 2026 10:15 WIB)* | Ada di `DEFAULT_DOKU_ENABLED_CHANNELS`; **jangan diganti ke SNAP** | **FAIL / BLOCKER** — Wajib tetap nonaktif di Production sampai status **`ACTIVE`** & Non-SNAP Checkout API terkonfirmasi |
| **Regular Sale - DOKU (Credit Card)** | `CREDIT_CARD` | **`UPDATING`** | Ada di `DEFAULT_DOKU_ENABLED_CHANNELS` | **FAIL / BLOCKER** — Wajib tetap nonaktif di Production sampai status **`ACTIVE`** |
| **QRIS** | `QRIS` | **`UPDATING`** | Tidak ada di default channel | **PASS (Tetap Nonaktif)** — Tetap dinonaktifkan |

---

## 4. Verifikasi Payment Engine, Keamanan, & Deployment

| Aspek Pemeriksaan | Hasil | Detail Observasi |
|---|---|---|
| **Server-Side Price, Quantity & `minOrder`** | **PASS** | [`createEngineOrder`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_payment-engine.js#L84-L210) memvalidasi `quantity` integer `1..1000`, menolak `< 1 m³` dan desimal (`422 INVALID_ORDER_INPUT`), menegakkan `prod.minOrder` (`422 MIN_ORDER_NOT_MET`), menolak `isActive === false` atau `checkoutEnabled === false` (`404 PAYMENT_PRODUCT_NOT_FOUND`), dan menghitung `unitPriceIdr * quantity` murni dari server (`payment_products`). |
| **Idempotency, Signature, Amount/Currency, Fulfillment** | **PASS** | Teruji di [`tests/paymentEngine.test.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/tests/paymentEngine.test.mjs) dan [`tests/dokuPayment.test.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/tests/dokuPayment.test.mjs): verifikasi signature HMAC-SHA256 raw `Buffer`, penolakan mismatch nominal/invoice, deduplikasi webhook ganda, dan fulfillment tunggal saat `PAID`. |
| **Distributed Rate Limiter** | **PASS** | Teruji di `tests/distributedRateLimiter.test.mjs`: batas 12 req/menit per UID, 24 req/menit per IP, state terdistribusi lintas instance, hashing UID/IP, TTL `expireAt`, dan fail-closed `503` saat Firestore gagal. |
| **Payment History & Reconciliation** | **PASS** | [`listUserPaymentOrders`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_payment-engine.js#L590) dan [`getEngineOrderStatus`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_payment-engine.js#L467) mengisolasi data per `userId` dan melakukan rekonsiliasi status DOKU. |
| **Vercel Serverless Functions (`<= 12`)** | **PASS** | Terverifikasi **12** file fungsi aktif di `api/` (tidak termasuk `api/_utils/` yang di-ignore Vercel karena awalan `_`): `api/bamboonomic/[action].js`, `api/game/reward.js`, `api/oauth/{authorize,register,token,userinfo}.js`, `api/payment/[action].js`, `api/pi/[action].js`, `api/share.js`, `api/shipping/rates.js`, `api/sso/mint-token.js`, `api/wallet/[action].js`. |
| **Firestore Rules** | **PASS (Lokal/Staging) / BLOCKED (Prod Deploy)** | Aturan keamanan teruji melalui unit/regression test; belum di-deploy ke `bamboochain-official`. |
| **Vercel Production Env Vars** | **BLOCKED (Inspeksi CLI Sandbox)** | `vercel env ls production` gagal di sandbox (`EPERM: mkdir` pada `AppData\Roaming\xdg.data\com.vercel.cli`). Berdasarkan verifikasi sebelumnya, `DOKU_ENV`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, dan `DOKU_ENABLED_CHANNELS` berstatus `Encrypted`, namun nilai aktual `DOKU_ENABLED_CHANNELS` belum terverifikasi ulang di sesi ini. |
| **Secret Scan & `.gitignore`** | **PASS (dengan catatan nonkritis)** | Tidak ada secret hardcoded pada source code (`src/`, `api/`). File kredensial staging `bamboochain-staging-firebase-adminsdk-fbsvc-c28d183e31.json` ada di root lokal (untracked oleh git), namun pola `*firebase-adminsdk*.json` belum masuk `.gitignore`. |
| **Unit & Regression Tests** | **PASS (`51/51`)** | `node --test tests/paymentEngine.test.mjs tests/dokuPayment.test.mjs tests/distributedRateLimiter.test.mjs tests/bamboonomic.test.mjs tests/aiProxy.test.mjs` — **51 passed, 0 failed, 0 skipped**. |
| **Production Build (`npm run build`)** | **PASS** | `vite build` selesai sukses dalam `5.04s`. |

---

## 5. Daftar Temuan Kritis & Nonkritis

### Temuan Kritis (Memblokir Go-Live)
1. **Belum Ada Kanal Pembayaran DOKU Production yang `ACTIVE`:** `Virtual Account BCA - Close Amount` (`VIRTUAL_ACCOUNT_BCA`), `Regular Sale - DOKU` (`CREDIT_CARD`), dan `QRIS` masih berstatus `UPDATING`.
2. **Default Fallback Channel pada [`_doku-client.js`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/api/payment/_doku-client.js#L6-L9) — `FIXED`:** Telah diubah menjadi fail-closed (`DEFAULT_DOKU_ENABLED_CHANNELS = []`, tidak ada kanal aktif tanpa `DOKU_ENABLED_CHANNELS` eksplisit & valid).
3. **Konfirmasi Resmi DOKU Production Belum Lengkap:** Belum ada bukti konfirmasi final untuk Notification URL (`https://www.bamboochain.id/api/payment/doku-notification`), MCC resmi, dan settlement DOKU.
4. **Katalog & Rules Production Belum Di-Deploy:** `payment_products`, update stok `ETkLTAtROgItmo4YBSwI`, dan `firestore.rules` baru siap di lokal/draft dan belum diterapkan ke `bamboochain-official`.

### Temuan Nonkritis
1. **`.gitignore` — `FIXED`:** Pola `*firebase-adminsdk*.json`, `*service-account*.json`, `*-credentials.json`, dan `.env.*` (`!.env.example`) telah ditambahkan ke [`.gitignore`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/.gitignore); `git ls-files` memastikan tidak ada credential yang ter-track.
2. **Vercel CLI Sandbox:** Pemeriksaan langsung `vercel env ls production` dari sandbox terhalang `EPERM` direktori cache CLI lokal.

---

## 6. Item yang Masih Menunggu DOKU & Keputusan Owner

### Menunggu DOKU
1. Status **`ACTIVE`** untuk `Virtual Account BCA - Close Amount` (`VIRTUAL_ACCOUNT_BCA`, Non-SNAP Checkout API).
2. Status **`ACTIVE`** untuk `Regular Sale - DOKU` (`CREDIT_CARD`).
3. Konfirmasi tertulis Notification URL `https://www.bamboochain.id/api/payment/doku-notification`, MCC resmi, dan jadwal/rekening settlement.
4. *(QRIS tetap dinonaktifkan sesuai kebijakan).*

### Keputusan Owner yang Masih Diperlukan
1. **Persetujuan Penyesuaian `DOKU_ENABLED_CHANNELS` / `_doku-client.js`:** Pastikan hanya channel yang benar-benar `ACTIVE` yang diaktifkan saat Go-Live.
2. **Persetujuan Eksekusi Production (setelah blocker DOKU selesai):**
   - Deploy `firestore.rules` ke `bamboochain-official`.
   - Seed `payment_products` dan update `ETkLTAtROgItmo4YBSwI` (`stock: 50000`, `merchantType: "ysnj"`) dari [`production-catalog-draft.json`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/docs/payment-engine/production-catalog-draft.json).
   - Jalankan `vercel deploy --prod`.
3. **Opsional (Masa Mendatang):** Penetapan harga/satuan `PO-PBL-03` dan tarif `BoomBoom` (keduanya saat ini aman dalam status nonaktif / `NEEDS_PRICING_CONFIG`).

---

## 7. Rekomendasi Akhir

**REKOMENDASI: `NO-GO`**

Meskipun fondasi teknis Payment Engine, fail-closed DOKU channel hardening ([`DOKU_FAIL_CLOSED_HARDENING_REPORT.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/DOKU_FAIL_CLOSED_HARDENING_REPORT.md)), keamanan server-side, distributed rate limiter, katalog draft, build (`4.87s`), dan **51/51** unit/regression tests telah **PASS**, terdapat **blocker kritis pada aktivasi kanal DOKU Production (`UPDATING`) serta konfirmasi Notification URL / MCC / settlement**. Production Go-Live tidak boleh dilakukan sampai seluruh blocker kritis di atas diselesaikan dan Owner memberikan persetujuan final eksekusi.
