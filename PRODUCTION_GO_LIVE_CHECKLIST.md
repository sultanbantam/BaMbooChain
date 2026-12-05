# Production Go-Live Checklist — BaMbooChain DOKU Payment Engine

**Target Production:** `https://www.bamboochain.id` & Firebase `bamboochain-official`  
**Draft Katalog Server-Side:** [`docs/payment-engine/production-catalog-draft.json`](docs/payment-engine/production-catalog-draft.json)  
**Status Saat Ini:** **Katalog Harga & `minOrder` B2B Disetujui Owner (Draft Siap) — Belum Seed Production, Menunggu Aktivasi Kanal DOKU & Persetujuan Final Go-Live**

---

## 1. Katalog Harga Disetujui Owner — Cibarani & B2B Pre-Order

- **Validasi Server-Side (`_payment-engine.js`):**
  - Pembelian di bawah `1` `m³` (`quantity < 1`, desimal, atau `< prod.minOrder`) ditolak (`422 INVALID_ORDER_INPUT` / `MIN_ORDER_NOT_MET`).
  - Nominal dihitung di backend sebagai `volume (quantity) × priceIdr` dari `payment_products/{productId}`; harga dan `minOrder` dari frontend diabaikan.
  - Produk dengan `isActive: false` atau `checkoutEnabled: false` (`PO-PBL-03`) ditolak server-side dan tidak ditampilkan di `PreOrderPage.jsx`.

| Product ID | Nama Produk | Modul | Harga Disetujui (IDR) | Satuan | `minOrder` Draft | Status Checkout Draft |
|---|---|---|---:|---|---|---|
| `PKG-WEEKEND-01` | Paket Cibarani | `cibarani_booking` | Rp1.000.000 | `person` | — | **Disetujui** (`isActive: true`) |
| `PRD-MADU-ODENG` | Madu Odeng | `cibarani_products` | Rp300.000 | `bottle` | — | **Disetujui** (`isActive: true`) |
| `PRD-GULA-AREN` | Gula Aren | `cibarani_products` | Rp50.000 | `kg` | — | **Disetujui** (`isActive: true`) |
| `PRD-PUPUK-GUANO` | Pupuk Guano | `cibarani_products` | Rp75.000 | `sack` | — | **Disetujui** (`isActive: true`) |
| `PRD-BAMBU-BATANG` | Bambu Batang | `cibarani_products` | Rp50.000 | `culm` | — | **Disetujui** (`isActive: true`) |
| `PO-BBB-01` | Bamboo Board | `b2b_preorder` | Rp10.000.000 | `m3` | `1` `m3` | **Disetujui** (`checkoutEnabled: true`, `isActive: true`) |
| `PO-BAK-02` | Bambu Laminasi | `b2b_preorder` | Rp20.000.000 | `m3` | `1` `m3` | **Disetujui** (`checkoutEnabled: true`, `isActive: true`) |
| `PO-PBL-03` | Produk B2B | `b2b_preorder` | `null` | `pending` | `null` | **NONAKTIF / DISEMBUNYIKAN** (`checkoutEnabled: false`, `isActive: false`) |

---

## 2. Katalog Kursus Berbayar — BaMbooChain Academy

- **Pemetaan ke `payment_products` (`_payment-engine.js`):** `createEngineOrder` memvalidasi `productId` dari koleksi `payment_products/{productId}` (sehingga Course ID statis `"1"`, `"2"`, `"3"` dan ID Firestore `"0UPyJYSQGsHiUAgTbHRp"` dipetakan langsung dengan `moduleCode: "academy"`, `sourceRecordId`, dan `priceIdr` di server).
- **Mekanisme Fulfillment (`_fulfillment-adapters.js`):** Setelah pembayaran DOKU berstatus `PAID` terverifikasi (webhook/Status Inquiry), backend otomatis menulis `academy_enrollments/acad_${sha256(userId + ':' + sourceRecordId)}` (`accessState: "active"`) **tepat satu kali (idempoten)**.
- **Integritas Materi:** Deskripsi, kategori, dan materi kursus di `AcademyPage.jsx` tidak diubah.

| Course ID (`productId`) | Nama Asli Kursus | Deskripsi / Metadata Asli | Harga Disetujui (IDR) | Satuan | Status |
|---|---|---|---:|---|---|
| `0UPyJYSQGsHiUAgTbHRp` *(Firestore `academy_courses`)* | **BAMBU SALAH BENTUK: Eksperimen desain untuk menemukan bentuk yang belum terpikirkan.** | Kursus oleh tutor `Mukoddas Syuhada` | Rp500.000 | `per person` | **Disetujui** (siap di draft `payment_products`) |
| `1` *(Static `AcademyPage.jsx`)* | **Masterclass: Budidaya Bambu Tepat Guna** | Kategori: `Pertanian` · `12` modul · Durasi `4.5 Jam` · `1.250` peserta *(tidak memiliki teks deskripsi terpisah pada array `courses`)* | Rp1.000.000 | `per person` | **Disetujui** (siap di draft `payment_products`) |
| `2` *(Static `AcademyPage.jsx`)* | **Sertifikasi Konstruksi Bambu Modular (BamBu 5.0)** | Kategori: `Arsitektur` · `8` modul · Durasi `6 Jam` · `840` peserta *(tidak memiliki teks deskripsi terpisah pada array `courses`)* | Rp2.000.000 | `per person` | **Disetujui** (siap di draft `payment_products`) |
| `3` *(Static `AcademyPage.jsx`)* | **Blockchain Bamboo: Tokenomics & Ekologi Web3** | Kategori: `Teknologi` · `15` modul · Durasi `8 Jam` · `2.100` peserta *(tidak memiliki teks deskripsi terpisah pada array `courses`)* | Rp3.000.000 | `per person` | **Disetujui** (siap di draft `payment_products`) |

---

## 3. Marketplace YSNJ (`marketplace_products` pada `bamboochain-official`)

Dari total **41 dokumen** `marketplace_products` di `bamboochain-official`:

### A. Produk YSNJ Disetujui (`1` dari `41` dokumen — siap update di draft)

| Product ID | Nama Produk | Vendor / Shop | `merchantType` Target | Stok Disetujui | Harga (IDR) | Status |
|---|---|---|---|---:|---:|---|
| `ETkLTAtROgItmo4YBSwI` | BMC140 Bibit Bambu Siap Tanam – Berbagai Jenis | `vendor: "admin_yayasan"`, `shopId: "admin_yayasan"` | `"ysnj"` (`isYsnjProduct: true`) | `50.000` `bibit` | Rp100.000 / `bibit` | **Disetujui** (disiapkan di draft; **belum ditulis ke Production**) |

### B. Produk Non-YSNJ (`40` dokumen — TIDAK DIUBAH)

- **PERPUBI (`27` produk):** `vendor: "founder"`, `shopId: "founder"` (`shopName: "PERPUBI"`), harga Rp30.000 – Rp36.000.000 — tetap tidak diubah.
- **Pengrajin `hasanudin.agus04` (`9` produk):** Rp100.000 – Rp200.000 — tetap tidak diubah.
- **Pengrajin `oji` (`2` produk):** Rp65.000 – Rp15.000.000 — tetap tidak diubah.
- **Pengrajin `appadjomin` (`1` produk):** Rp260.000 — tetap tidak diubah.
- **Tanpa Pemilik (`1` produk):** `51G5LDoBioFneBXO4YqZ` (Sedotan, Rp5.000, `vendor: null`) — tetap tidak diubah.

---

## 4. Checklist Sebelum Eksekusi Production (Menunggu Persetujuan Final)

1. **Katalog Harga & `minOrder` (`m3`) Disetujui:**
   - `PO-BBB-01` & `PO-BAK-02` sudah final (`minOrder: 1`, `minOrderUnit: "m3"`, `checkoutEnabled: true`, `isActive: true`).
   - `PO-PBL-03` tetap nonaktif (`priceIdr: null`, `minOrder: null`, `checkoutEnabled: false`, `isActive: false`) dan tidak ditampilkan di UI sampai harga & minimum order ditetapkan.
2. **Aktivasi Kanal DOKU Production:**
   - `Virtual Account BCA - Close Amount`: **`UPDATING`** *(pengajuan 2 Desember 2026 pukul 10:15 WIB)* — tunggu **`ACTIVE`** & dukungan Checkout API Non-SNAP (`VIRTUAL_ACCOUNT_BCA`).
   - `Regular Sale - DOKU` (`CREDIT_CARD`): **`UPDATING`** — tunggu **`ACTIVE`**.
   - `QRIS`: **`UPDATING`** — tetap nonaktif.
   - `Accept Order`: **`ACTIVE`**.
   - Konfirmasi Notification URL `https://www.bamboochain.id/api/payment/doku-notification`, kode MCC resmi, dan settlement DOKU.
3. **Eksekusi Production (Hanya Setelah Persetujuan Final Owner):**
   - Deploy `firestore.rules` yang sudah teruji ke `bamboochain-official`.
   - Seed `payment_products` dan update `ETkLTAtROgItmo4YBSwI` (`stock: 50000`, `merchantType: "ysnj"`) ke `bamboochain-official` sesuai [`docs/payment-engine/production-catalog-draft.json`](docs/payment-engine/production-catalog-draft.json).
   - Deploy Vercel Production (`bamboochain.id`) — tetap menjaga `BoomBoom` (`NEEDS_PRICING_CONFIG`), `Events` (`EjZLrmeM7AjALZaZGJ8K`, Rp650.000), `BMC`, `Midtrans`, `KoDiBa`, `Ngopi Points`, dan modul gratis tidak berubah.
