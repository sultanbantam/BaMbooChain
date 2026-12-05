# Production Smoke Test Plan — BaMbooChain Payment Engine

**Kebijakan Pengujian:**  
- **Fase 1 (DOKU Sandbox + Vercel Preview — Wajib Sebelum Cutover):** Seluruh transaksi uji wajib menggunakan **DOKU Sandbox**. Dilarang melakukan transaksi riil.
- **Fase 2 (Production — Hanya Setelah DOKU `ACTIVE` & Disetujui Owner):** Jalankan Gatekeeper Checks non-destruktif terlebih dahulu, baru verifikasi end-to-end terkontrol.

---

## 1. Pemisahan Lingkungan Uji: Sandbox vs Production

| Aspek | Fase 1: DOKU Sandbox (Pra-Go-Live) | Fase 2: Production (Pasca-Go-Live) |
|---|---|---|
| **Target Endpoint** | Vercel Preview / Local (`DOKU_ENV=sandbox`) | `https://www.bamboochain.id` (`DOKU_ENV=production`) |
| **Kredensial & Dana** | Sandbox Client ID/Secret — **tidak ada dana riil** | Production Client ID/Secret — hanya setelah Owner menyetujui uji terkontrol |
| **Kanal Aktif** | Kanal Sandbox (`VIRTUAL_ACCOUNT_BCA`, dll.) | **Hanya** kanal Non-SNAP yang berstatus `ACTIVE` di DOKU Back Office (`QRIS` tetap nonaktif) |

---

## 2. Matriks Kriteria Uji, PASS/FAIL, & Rollback Trigger

| Test Case | Lingkup | Expected Result | PASS Criteria | FAIL Criteria | Rollback Trigger |
|---|---|---|---|---|---|
| **1. Negative Guards (`BoomBoom`, `PO-PBL-03`, `<1 m³`, Unauth)** | Sandbox & Production (Non-Destruktif) | `BoomBoom` -> `422 NEEDS_PRICING_CONFIG`; `PO-PBL-03` -> `404 PAYMENT_PRODUCT_NOT_FOUND`; B2B `<1 m³` -> `422`; Tanpa auth -> `401` | Seluruh guard mengembalikan status & kode error tepat; `PO-PBL-03` tidak tampil di UI | Salah satu produk nonaktif/`BoomBoom` bisa checkout atau `<1 m³` lolos | **Immediate Rollback / Kill-Switch** jika checkout tanpa harga atau `<1 m³` lolos |
| **2. Checkout Creation & Anti-Tampering** | Sandbox dulu, lalu Production | Order dibuat dengan harga server; field `priceIdr`/`totalIdr`/`minOrder` dari frontend diabaikan | `totalIdr === volume × harga server`; `payment_orders/{orderId}` berstatus awal `CREATED` | Nominal mengikuti input client atau order gagal tanpa error valid | **Immediate Rollback** jika nominal client memengaruhi `totalIdr` |
| **3. Payment Provider Response (DOKU)** | Sandbox dulu, lalu Production | DOKU Checkout URL terbentuk hanya untuk kanal `ACTIVE` dalam allowlist | HTTP `200`, URL domain resmi DOKU (`sandbox.doku.com` / `checkout.doku.com`), **0** kanal `UPDATING`/`QRIS` | Muncul kanal `UPDATING`/`QRIS`, atau HTTP `5xx` saat kanal aktif seharusnya siap | **Kill-Switch (`DOKU_ENABLED_CHANNELS=""`) / Rollback** jika kanal tidak sah muncul |
| **4. Webhook Signature Verification** | Sandbox dulu, lalu Production | Webhook valid (`Client-Id`, `Request-Id`, `Request-Timestamp`, `Digest`, `Signature` raw `Buffer`) diterima; signature palsu ditolak | Signature valid -> `200`; signature/body dimodifikasi -> `401`/`403` | Signature tidak valid diterima atau signature resmi ditolak `401` | **Immediate Kill-Switch** jika signature invalid diterima |
| **5. Amount & Currency Verification** | Sandbox dulu, lalu Production | Webhook dengan nominal ≠ `order.totalIdr` atau mata uang ≠ `IDR` ditolak | Mismatch nominal/invoice/currency ditolak (`409`/`422`), status order tidak berubah ke `paid` | Order berubah menjadi `paid` padahal nominal tidak cocok | **Immediate Kill-Switch & Audit** |
| **6. Status `PAID` & Transisi State** | Sandbox dulu, lalu Production | Status berubah `CREATED`/`PENDING` -> `PAID` secara atomik; status gagal/expired tidak pernah menjadi `PAID` | State akhir sesuai status DOKU (`paid`, `failed`, `expired`); replay webhook mengembalikan `duplicate` | Transisi mundur (`paid` -> `pending`) atau `failed` menjadi `paid` | **Immediate Rollback** |
| **7. Fulfillment Exactly Once** | Sandbox dulu, lalu Production | Webhook ganda (2x+) hanya menghasilkan tepat **1** fulfillment (`academy_enrollments`, `cibarani_payment_fulfillments`, `b2b_preorders`, atau stok/order marketplace) | Jumlah record fulfillment tepat **`1`**; pengiriman webhook ke-2 tidak menggandakan enrollment/stok | Terjadi **2+** enrollment/pengurangan stok atau `0` fulfillment saat `PAID` | **Immediate Kill-Switch & Rekonsiliasi** |
| **8. Payment History** | Sandbox dulu, lalu Production | Transaksi tampil di `PaymentHistoryPanel` hanya untuk `userId` pemilik | User melihat transaksinya sendiri; user lain tidak dapat membaca (`permission-denied`/tidak muncul) | Transaksi hilang atau data user lain bocor | **Immediate Rollback Firestore Rules / API** |
| **9. Refund (Jika Tersedia & Dikonfigurasi)** | Sandbox / Production *(jika diaktifkan)* | Hanya admin/backend tepercaya yang dapat mencatat/memproses refund; client write ke `payment_refunds` ditolak | Client write `payment_refunds` -> `permission-denied`; refund server-side tercatat idempoten di `payment_refunds` | Client biasa dapat menulis ke `payment_refunds` | **Immediate Rollback Firestore Rules** |

---

## 3. Regresi Sistem Existing (Wajib PASS)

- Midtrans Marketplace, BMC Token, KoDiBa, dan seluruh modul gratis berfungsi normal tanpa error pada Production maupun Sandbox.
