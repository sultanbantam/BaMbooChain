import { execSync } from 'node:child_process';

const TARGET_PROJECT = 'bamboochain-staging';

if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PROJECT_ID !== TARGET_PROJECT) {
  throw new Error(`ABORT: Refusing to seed non-staging project "${process.env.FIREBASE_PROJECT_ID}".`);
}

function getAccessToken() {
  return execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
}

function toFirestoreValue(val) {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function toFirestoreDocument(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) fields[k] = toFirestoreValue(v);
  }
  return { fields };
}

const STAGING_YSNJ_SHOP = {
  id: 'admin_yayasan',
  username: 'admin_yayasan',
  shopName: 'Yayasan Sahabat Nusantara Jaya (YSNJ)',
  description: 'Katalog resmi komoditas dan produk bambu Yayasan Sahabat Nusantara Jaya.',
  brandLogo: 'gambar/logo-ysnj.png',
  thumbnail: 'gambar/laminasi.png',
  status: 'Active',
  verified: true,
  merchantType: 'ysnj',
  createdAt: new Date('2026-11-30T22:00:00.000Z'),
};

const STAGING_YSNJ_PRODUCTS = [
  {
    id: 'ysnj_bambu_petung_01',
    name: 'Bambu Petung Laminasi YSNJ (Staging)',
    category: 'Material konstruksi',
    priceIdr: 100000,
    stock: 98,
    unit: 'Batang',
    weightGrams: 2500,
    vendor: 'admin_yayasan',
    shopId: 'admin_yayasan',
    merchantType: 'ysnj',
    isYsnjProduct: true,
    verified: true,
    rating: 5,
    status: 'Approved',
    img: 'gambar/laminasi.png',
    images: ['gambar/laminasi.png'],
    description: 'Bambu petung laminasi berkualitas tinggi produksi resmi Yayasan Sahabat Nusantara Jaya untuk konstruksi dan pengujian Staging.',
    specs: ['Bambu Petung Pilihan', 'Proses Laminasi Presisi', 'Standar Konstruksi YSNJ'],
    createdAt: new Date('2026-12-05T04:00:00.000Z'),
  },
  {
    id: 'ysnj_bibit_bambu_01',
    name: 'BMC140 Bibit Bambu Siap Tanam – Berbagai Jenis',
    category: 'Lainnya',
    priceIdr: 50000,
    stock: 150,
    unit: 'Unit',
    weightGrams: 1000,
    vendor: 'admin_yayasan',
    shopId: 'admin_yayasan',
    merchantType: 'ysnj',
    isYsnjProduct: true,
    verified: true,
    rating: 5,
    status: 'Approved',
    img: 'gambar/bdb.jpg',
    images: ['gambar/bdb.jpg'],
    description: 'Bibit bambu siap tanam berkualitas hasil budi daya jejaring pegiat bambu YSNJ.',
    specs: ['Bibit siap tanam', 'Berbagai jenis bambu', 'Metode stek terstandar'],
    createdAt: new Date('2026-12-05T03:50:00.000Z'),
  },
  {
    id: 'ysnj_interior_bambu_01',
    name: 'Panel Interior Anyaman Bambu YSNJ',
    category: 'Furniture',
    priceIdr: 350000,
    stock: 40,
    unit: 'Lembar',
    weightGrams: 3000,
    vendor: 'admin_yayasan',
    shopId: 'admin_yayasan',
    merchantType: 'ysnj',
    isYsnjProduct: true,
    verified: true,
    rating: 5,
    status: 'Approved',
    img: 'gambar/interior.png',
    images: ['gambar/interior.png'],
    description: 'Panel interior berbahan bambu olahan YSNJ untuk estetika ruang ramah lingkungan.',
    specs: ['Finishing Natural', 'Anti Rayap', 'Ramah Lingkungan'],
    createdAt: new Date('2026-12-05T03:40:00.000Z'),
  },
  {
    id: 'ysnj_sedotan_bambu_01',
    name: 'Sedotan Bambu Organik YSNJ (Set 10 Pcs)',
    category: 'Kerajinan',
    priceIdr: 25000,
    stock: 200,
    unit: 'Set',
    weightGrams: 200,
    vendor: 'admin_yayasan',
    shopId: 'admin_yayasan',
    merchantType: 'ysnj',
    isYsnjProduct: true,
    verified: true,
    rating: 5,
    status: 'Approved',
    img: 'gambar/produk/sdt.jpeg',
    images: ['gambar/produk/sdt.jpeg', 'gambar/produk/sdt2.jpeg', 'gambar/produk/sdt3.jpeg'],
    description: 'Sedotan bambu organik reusable bebas bahan kimia, higienis dan ramah lingkungan.',
    specs: ['100% Bambu Alami', 'Reusable & Food Grade', 'Isi 10 Pcs + Sikat'],
    createdAt: new Date('2026-12-05T03:30:00.000Z'),
  },
  {
    id: 'ysnj_besek_bambu_01',
    name: 'BMC120 Besek Bambu Anyaman Alami YSNJ',
    category: 'Kerajinan',
    priceIdr: 45000,
    stock: 120,
    unit: 'Set',
    weightGrams: 500,
    vendor: 'admin_yayasan',
    shopId: 'admin_yayasan',
    merchantType: 'ysnj',
    isYsnjProduct: true,
    verified: true,
    rating: 5,
    status: 'Approved',
    img: 'gambar/produk/r1.jpeg',
    images: ['gambar/produk/r1.jpeg', 'gambar/produk/r2.jpeg'],
    description: 'Wadah besek bambu anyaman pengrajin binaan YSNJ untuk kemasan pangan dan bingkisan.',
    specs: ['Anyaman Tangan Rapi', 'Kemasan Alami', 'Produk Resmi YSNJ'],
    createdAt: new Date('2026-12-05T03:20:00.000Z'),
  },
];

async function upsertDoc(token, collectionName, docId, payload) {
  const url = `https://firestore.googleapis.com/v1/projects/${TARGET_PROJECT}/databases/(default)/documents/${collectionName}/${docId}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'x-goog-user-project': TARGET_PROJECT,
    },
    body: JSON.stringify(toFirestoreDocument(payload)),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Failed ${collectionName}/${docId}: HTTP ${res.status} ${JSON.stringify(data)}`);
  }
  return data;
}

async function main() {
  console.log(`Seeding controlled YSNJ catalog to STAGING ONLY: ${TARGET_PROJECT}`);
  const token = getAccessToken();

  await upsertDoc(token, 'marketplace_shops', STAGING_YSNJ_SHOP.id, STAGING_YSNJ_SHOP);
  console.log(`Upserted marketplace_shops/${STAGING_YSNJ_SHOP.id}`);

  for (const prod of STAGING_YSNJ_PRODUCTS) {
    await upsertDoc(token, 'marketplace_products', prod.id, prod);
    console.log(`Upserted marketplace_products/${prod.id} (${prod.name}, Rp${prod.priceIdr})`);
  }

  console.log(`Done. Seeded ${STAGING_YSNJ_PRODUCTS.length} verified YSNJ products to ${TARGET_PROJECT}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
