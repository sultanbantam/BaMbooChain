# BaMbooChain Integration Stabilization Report
## Before GitHub Commit & Vercel Preview

**Tanggal:** 2 Desember 2026  
**Branch Lokal:** `bamboonomic-phase2` (`HEAD`: `372a67cd`)  
**Status:** Stabilisasi selesai (read-only terhadap Production; tidak ada commit, push, merge, atau deploy)

---

## 1. Status Kesiapan Ringkas

| Tahap | Status | Keterangan |
|---|---|---|
| **READY FOR COMMIT** | **YES (Selektif)** | Daftar file bersih per kategori tersedia di [`GITHUB_SELECTIVE_COMMIT_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/GITHUB_SELECTIVE_COMMIT_PLAN.md). |
| **READY FOR PUSH** | **YES (Setelah Commit Selektif)** | Push ke `origin bamboonomic-phase2`; perhatikan sinkronisasi `2` commit `main` (`EventRegistrationModal.jsx`) sebelum merge ke `main`. |
| **READY FOR PREVIEW** | **YES** | **58/58** core & legacy-compatibility tests PASS, `npm run build` PASS (`7.37s`), **12/12** serverless functions, konfigurasi Sandbox & Staging terisolasi di [`VERCEL_PREVIEW_FINAL_CHECKLIST.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/VERCEL_PREVIEW_FINAL_CHECKLIST.md). |
| **BLOCKED ITEMS** | **Production Go-Live (`NO-GO`)** | Kanal DOKU Production (`VIRTUAL_ACCOUNT_BCA`, `CREDIT_CARD`, `QRIS`) masih `UPDATING`, konfirmasi Notification URL/MCC/settlement belum lengkap, `firestore.rules` & seed `bamboochain-official` belum dijalankan, dan env var Production perlu verifikasi visual di Vercel Dashboard. |

---

## 2. Resolusi 2 Contract Test Failures (`tools/marketplace-contract-harness`)

### A. Akar Masalah Sebenarnya
1. Kedua test yang gagal (`source-remediation.test.js` baris 100–108 dan `marketplace-frontend-api.test.js` baris 119–133) berasal dari **harness v2 yang belum ter-commit** (`tools/marketplace-contract-harness/`), yang secara statis memeriksa bahwa `src/context/MarketplaceContext.jsx`:
   - Tidak memiliki `collection(db, "marketplace_products")` atau `collection(db, "marketplace_orders")`,
   - Tidak mengimpor `addDoc`/`setDoc`/`updateDoc`/`deleteDoc`/`serverTimestamp`,
   - Mengarahkan seluruh operasi ke `marketplaceApi.listProducts` / `marketplaceApi.listOrders` dan `unavailable`.
2. **Keputusan Arsitektur Saat Ini:** Implementasi `src/context/MarketplaceContext.jsx` **sengaja mempertahankan** kompatibilitas Firestore legacy (`marketplace_products` dan `marketplace_orders`) sesuai ketentuan Owner agar **CRUD produk UMKM existing dan transaksi Marketplace existing tetap berjalan** (dilindungi `firestore.rules`: YSNJ dikunci ke `isServerAdmin()`, `marketplace_orders` `update` dikunci ke `isServerAdmin()`, `delete: false`, dan `provider != 'doku'` pada create).
3. Menghapus fallback Firestore di `MarketplaceContext.jsx` hanya demi meluluskan 2 regex test di `tools/marketplace-contract-harness/` akan **merusak Marketplace UMKM existing**.

### B. Tindakan Stabilisasi & Regression Test
1. `src/context/MarketplaceContext.jsx` **dipertahankan** tanpa menghapus kompatibilitas UMKM existing.
2. Ditambahkan regression test baru [`tests/marketplaceLegacyCompat.test.mjs`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/tests/marketplaceLegacyCompat.test.mjs) yang memverifikasi:
   - `MarketplaceContext.jsx` tetap mempertahankan CRUD produk UMKM & kompatibilitas order existing.
   - `firestore.rules` tetap melindungi YSNJ & ledger pembayaran sambil mengizinkan CRUD UMKM non-YSNJ.
   - `api/payment/[action].js` tetap mempertahankan seluruh route Midtrans (`midtrans-charge`, `midtrans-notification`, `midtrans-orchestration`) dan DOKU (`doku-order-create`, `doku-charge`, `doku-status`, `doku-notification`, `engine-order-create`, `engine-checkout`, `engine-status`).
3. **Hasil Uji:**
   - **Core + Legacy Compat Suite (`tests/*.test.mjs`):** **58/58 PASS** (`0` fail).
   - **Contract Harness (`tools/marketplace-contract-harness/test/`):** **124 pass, 2 fail (pengecualian arsitektural terdokumentasi di atas), 1 todo** — termasuk **20/20 PASS** pada Midtrans & financial invariants.

---

## 3. Git Branch Safety & Analisis 2 Commit Terbaru `main`

- **Posisi Branch:** `bamboonomic-phase2` (`HEAD: 372a67cd`) berada **`15` commit ahead** dan **`2` commit behind** `main`.
- **2 Commit di `main` (`HEAD..main`):**
  1. `6f527504` — `fix(events): fix registration modal navigation buttons and add Lainnya activity input`
  2. `e6d72bd8` — `fix(events): sync registration step 4 with free event setting (isPaid=false)`
- **Temuan Kunci:** Kedua commit di `main` **hanya** menyentuh 1 file: `src/components/community/EventRegistrationModal.jsx`. Pemeriksaan `git diff HEAD -- src/components/community/EventRegistrationModal.jsx` menunjukkan bahwa perubahan lokal pada `bamboonomic-phase2` sudah memuat perbaikan yang sama (`isFreeEvent`, `activityOther`, `e.preventDefault(); e.stopPropagation()`).
- **Risiko Konflik:** Sangat rendah dan terbatas pada `src/components/community/EventRegistrationModal.jsx` saat nanti melakukan merge `main` ke `bamboonomic-phase2` (tidak ada konflik pada file Payment Engine, Bamboonomic, Midtrans, DOKU, atau `firestore.rules`).
- **Strategi Integrasi Aman:**
  1. Lakukan **selective commit** di `bamboonomic-phase2` sesuai [`GITHUB_SELECTIVE_COMMIT_PLAN.md`](file:///c:/Users/dummy/Documents/Projects/website-yayasan/GITHUB_SELECTIVE_COMMIT_PLAN.md) (tanpa reset/rebase/force-push).
  2. Push `bamboonomic-phase2` ke `origin bamboonomic-phase2`.
  3. Deploy & verifikasi **Vercel Preview** dari `bamboonomic-phase2`.
  4. Sebelum PR/merge ke `main`, lakukan `git merge origin/main` dengan perhatian khusus pada `EventRegistrationModal.jsx`.
