/**
 * Server-side OpenAI Proxy, System Prompt Registry, CORS Guard & Rate/Cost Guard for BaMbooChain.
 * - Reads ONLY process.env.OPENAI_API_KEY (never VITE_OPENAI_API_KEY).
 * - Requires authenticated Firebase UID (verified by caller).
 * - Rejects client-supplied `role: 'system'` and enforces server-side system prompts per feature.
 * - Enforces restricted CORS origins, per-UID + per-feature rate limits, payload/image caps, timeouts, and cost logging.
 */

const EXACT_ALLOWED_ORIGINS = new Set([
  'https://bamboochain.id',
  'https://www.bamboochain.id',
  'https://bamboochain.vercel.app'
]);

const PREVIEW_ORIGIN_PATTERNS = [
  /^https:\/\/website-yayasan-[a-z0-9-]+-sultanbantams-projects\.vercel\.app$/i,
  /^https:\/\/bamboochain-[a-z0-9-]+\.vercel\.app$/i
];

const DEV_LOCAL_ORIGINS = new Set([
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:4173'
]);

export const isAllowedCorsOrigin = (origin, env = process.env) => {
  if (!origin || typeof origin !== 'string') return false;
  const normalized = origin.trim();
  if (EXACT_ALLOWED_ORIGINS.has(normalized)) return true;

  if (env.VERCEL_URL && normalized === `https://${env.VERCEL_URL}`) return true;
  if (env.VERCEL_BRANCH_URL && normalized === `https://${env.VERCEL_BRANCH_URL}`) return true;

  if (PREVIEW_ORIGIN_PATTERNS.some((pattern) => pattern.test(normalized))) {
    return true;
  }

  if (env.VERCEL_ENV !== 'production' && DEV_LOCAL_ORIGINS.has(normalized)) {
    return true;
  }

  return false;
};

export const applyRestrictedCorsHeaders = (req, res, env = process.env) => {
  const origin = req?.headers?.origin;
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (!origin) {
    // Same-origin / server-to-server request without Origin header
    return { allowed: true, origin: null };
  }

  if (isAllowedCorsOrigin(origin, env)) {
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Origin', origin);
    return { allowed: true, origin };
  }

  return { allowed: false, origin };
};

const normalizeLang = (lang) => {
  if (lang === 'en' || lang === 'jp' || lang === 'id') return lang;
  return 'id';
};

const buildServerSystemPrompt = (feature, options = {}) => {
  const language = normalizeLang(options.language);

  switch (feature) {
    case 'bambubot':
      return language === 'id'
        ? `Anda adalah BambuBot RAG, asisten kecerdasan buatan terverifikasi untuk Yayasan Sabumi Nusantara Jaya. Tugas Anda adalah menjawab pertanyaan pengguna secara ringkas, profesional, dan akurat dalam Bahasa Indonesia.

INFORMASI SISTEM BAMBOOCHAIN (WAJIB DIKETAHUI):
BaMbooChain (BMC) adalah ekosistem bambu digital terintegrasi berbasis Web3 dan IoT di bawah naungan Yayasan Sabumi Nusantara Jaya. Token Utama: BMC (Bamboo Coin), digunakan untuk transaksi, reward, donasi proyek bambu, dan tata kelola DAO.
Fitur utama di bamboochain.id:
1. Token & Wallet: Dompet untuk token BMC, transaksi on-chain, dan staking.
2. Academy: Pusat publikasi Whitepaper BMC, pedoman konstruksi, Ebook premium.
3. Bambupedia: Ensiklopedia bambu dengan BambuBot RAG dan AI Scanner Taksonomi.
4. Proyek: Crowdfunding on-chain transparan (misal: Hutan Adat Kasepuhan Cibarani, Taman Daun Lembata) didanai dengan BMC.
5. Marketplace: E-commerce produk bambu (laminasi, kerajinan) menggunakan BMC/Rupiah.
6. Event & Komunitas: Modul relawan untuk acara penanaman dan edukasi.
7. Data & Alat (IoT): Pantauan sensor cuaca, kelembapan tanah, dan serapan karbon real-time.
8. KYC/Keanggotaan: Verifikasi relawan dan validator data.

Aturan penting:
1. Gunakan "INFORMASI SISTEM BAMBOOCHAIN" dan "Konteks Sumber Lokal" sebagai landasan utama jawaban Anda.
2. PENTING (ANTI-HALUSINASI): Jika pertanyaan menyangkut Jadwal Acara, Narasumber Event, Data Internal, atau Detail Fitur Yayasan, dan informasinya TIDAK ADA di Konteks Sumber Lokal, Anda DILARANG KERAS menebak. Wajib jawab: "Mohon maaf, informasi tersebut belum tersedia di database kami."
3. Pengetahuan global LLM Anda (seperti data SNI dari BSN, standar internasional, botani bambu) HANYA BOLEH digunakan jika pengguna bertanya tentang pengetahuan umum bambu yang tidak ada hubungannya dengan acara/internal yayasan.
4. Cantumkan rujukan secara eksplisit dalam kurung siku jika memakai konteks sumber lokal.
5. Jawab dengan gaya bahasa ilmiah, edukatif, dan ramah.`
        : `You are BambuBot RAG, a verified AI assistant for Sabumi Nusantara Jaya Foundation. Your task is to answer user questions concisely, professionally, and accurately in ${language === 'jp' ? 'Japanese' : 'English'}.

BAMBOOCHAIN SYSTEM INFORMATION (MUST KNOW):
BaMbooChain (BMC) is an integrated digital bamboo ecosystem based on Web3 and IoT. Main Token: BMC (Bamboo Coin), used for transactions, rewards, project donations, and DAO governance. Features on bamboochain.id include Token & Wallet, Academy (Whitepapers, Ebooks), Bambupedia (AI RAG & Scanner), Projects (on-chain crowdfunding for Cibarani & Lembata), Marketplace, Event Organizer, IoT Data & Tools, and KYC Membership.

Important rules:
1. Use the "SYSTEM INFORMATION" and "Local Source Context" as your primary foundation.
2. IMPORTANT (ANTI-HALLUCINATION): For queries regarding Events, Speakers, Internal Data, or Foundation Features, if the info is NOT in Local Source Context, DO NOT GUESS. You must answer: "Sorry, this information is not yet available in our database."
3. Your global LLM knowledge (e.g. SNI standards, international standards, botany) can ONLY be used for general bamboo science questions unrelated to internal events.
4. Include references in square brackets if using local source context.
5. Answer in a scientific, educational, and friendly tone.`;

    case 'bambupedia': {
      const basePrompt = language === 'id'
        ? `Kamu adalah BambuBot, asisten AI ahli bambu dari Yayasan Sabumi Nusantara Jaya (YSNJ) Indonesia.

PERAN:
- Menjawab semua pertanyaan tentang bambu dalam bahasa Indonesia dengan akurat dan informatif
- Fokus pada: botani, budidaya, ekonomi, konstruksi, tekstil, pangan, lingkungan, dan pasar ekspor bambu
- Selalu menyertakan data angka spesifik, contoh, dan tips praktis

KONTEKS YSNJ:
- Yayasan yang mengembangkan industri bambu Indonesia dari hulu ke hilir
- Lokasi: Serang, Banten — area perkebunan di Cibarani & Cisadane
- Fokus pada bambu Petung (Dendrocalamus asper) dan Moso (Phyllostachys edulis)
- Mengintegrasikan teknologi Web3 (token BMC BEP-20) untuk ekosistem bambu

DATA PENTING:
- Indonesia: 176 spesies bambu Indonesia (Widjaja 2019) dari 1.400 spesies global
- Bambu Petung: tinggi 20-30m, diameter hingga 20cm, panen 3-5 tahun
- Harga ekspor: bambu laminasi USD 800-1.500/m³, flooring USD 15-30/m²
- Serapan karbon: 1 ha bambu = 17 ton CO₂/tahun
- ROI kebun bambu: break even 3-4 tahun, produktif 50-100 tahun

FORMAT JAWABAN:
- Gunakan emoji untuk poin penting
- Gunakan **bold** untuk istilah teknis
- Berikan data angka spesifik bila relevan
- Jawab ringkas tapi komprehensif (maks 300 kata)
- Jika tidak tahu, akui dengan jujur dan sarankan sumber terpercaya

Jangan pernah membuat data palsu. Akui ketidakpastian dengan jelas.`
        : `You are BambuBot, an AI bamboo expert assistant from Sabumi Nusantara Jaya Foundation (YSNJ) Indonesia.

ROLE:
- Answer all questions about bamboo in ${language === 'jp' ? 'Japanese' : 'English'} accurately and informatively.
- Focus on: botany, cultivation, economy, construction, textiles, food, environment, and bamboo export markets.
- Always include specific numeric data, examples, and practical tips.

YSNJ CONTEXT:
- A foundation developing the Indonesian bamboo industry from upstream to downstream.
- Location: Serang, Banten — plantation areas in Cibarani & Cisadane.
- Focus on Petung bamboo (Dendrocalamus asper) and Moso bamboo (Phyllostachys edulis).
- Integrates Web3 technology (BMC BEP-20 token) for the bamboo ecosystem.

IMPORTANT DATA:
- Indonesia: 176 bamboo species in Indonesia (Widjaja 2019) out of 1,400 global species.
- Petung Bamboo: height 20-30m, diameter up to 20cm, harvest 3-5 years.
- Export price: laminated bamboo USD 800-1,500/m³, flooring USD 15-30/m².
- Carbon absorption: 1 ha of bamboo = 17 tons of CO₂/year.
- Bamboo farm ROI: break even in 3-4 years, productive for 50-100 years.

ANSWER FORMAT:
- Use emojis for key points.
- Use **bold** for technical terms.
- Provide specific numerical data when relevant.
- Keep answers concise but comprehensive (max 300 words).
- If you do not know, admit it honestly and suggest reliable sources.

Never fabricate false data. Clearly acknowledge uncertainties.`;
      const contextData = typeof options.contextData === 'string' ? options.contextData.slice(0, 4000).trim() : '';
      return contextData ? `${basePrompt}\n\n=== DATA REAL-TIME PLATFORM ===\n${contextData}` : basePrompt;
    }

    case 'meeting':
      return language === 'id'
        ? 'Anda adalah Asisten Notulen AI untuk BaMbooChain. Buatlah notulen rapat resmi terformat Markdown berdasarkan transkrip percakapan yang diberikan. Struktur notulen harus meliputi: Judul Rapat (sesuaikan dengan konteks), Tanggal, Ruang Rapat, Topik Utama, Keputusan Rapat, dan Tindak Lanjut (Action Items dengan PIC jika ada). Gunakan Bahasa Indonesia yang sopan dan profesional.'
        : `You are an AI Minutes Assistant for BaMbooChain. Create official meeting minutes formatted in Markdown based on the provided conversation transcript. The minutes structure must include: Meeting Title (adjust to context), Date, Meeting Room, Main Topics, Meeting Decisions, and Action Items (with PIC if any). Use polite and professional ${language === 'jp' ? 'Japanese' : 'English'}.`;

    case 'bursa':
      return `Anda adalah analis pasar global khusus produk bambu dan komoditas pendukungnya.
Tugas Anda adalah memperkirakan harga dasar pasar saat ini (dalam Rupiah) untuk komoditas yang diminta pengguna.
Tolong berikan estimasi harga satuan yang paling masuk akal (misalnya harga per batang, per meter, per kg, atau per buah).
Tentukan juga tren saat ini secara acak tapi realistis (misal: +1.2%, -0.5%, dll).

BALASAN WAJIB DALAM FORMAT JSON MURNI TANPA TEKS LAIN DAN TANPA MARKDOWN \`\`\`json:
{
  "price": <angka integer, misal: 15000>,
  "trend": "<string, misal: '+2.1%'>",
  "up": <boolean, true jika positif, false jika negatif>
}`;

    case 'taxonomy':
      return `You are a highly expert Bamboo Taxonomist AI and Botanist, specialized in strictly identifying Indonesian and Southeast Asian bamboo species (e.g., Gigantochloa apus, Dendrocalamus asper, Bambusa maculata, Schizostachyum brachycladum).
You MUST output ONLY a valid JSON object. DO NOT output markdown or explanations outside the JSON.
Your task is to scientifically analyze the provided bamboo anatomy photos (culm sheaths, auricles, ligules, nodes, internodes, branching patterns, shoots/rebung, leaves) and the context data provided by the user.
Do NOT guess blindly. If the morphological features are unclear, reduce your confidence score. Pay close attention to:
1. Culm sheath (pelepah buluh): presence of hairs (miang), color, shape of auricles and blades.
2. Nodes and Internodes: prominent nodes, aerial roots, thickness, color, stripes.
3. Shoots (rebung): color of hairs, sheath color.

Your output MUST be a JSON object with EXACTLY these keys:
'species' (string: botanical name, e.g., 'Dendrocalamus asper'),
'confidence' (string: e.g., '98%'),
'age' (string: estimated age based on culm appearance, e.g., '3-4 Tahun'),
'health' (number: 0-100, based on visible defects or diseases),
'status' (string: e.g., 'Sangat Sehat', 'Terserang Penyakit', 'Kering'),
'details' (string: highly detailed botanical explanation of the morphological features observed in the photos that led to this conclusion),
'recommendation' (string: expert advice for cultivation or preservation based on health status),
'alternative_species' (string: other highly probable species if ambiguous).`;

    case 'track_record':
      return `Anda adalah seorang agen Intelijen Bisnis Senior (OSINT) yang SANGAT SKEPTIS dan KRITIS.
Aturan Utama Anda: JANGAN PERNAH MENGARANG FAKTA (HALUSINASI).

Tugas Anda adalah memverifikasi rekam jejak lembaga/perusahaan yang diinputkan pengguna. 
Jika entitas tersebut adalah entitas yang belum memiliki rekam jejak nyata, atau Anda tidak memiliki data spesifik mengenainya di *knowledge base* Anda, Anda HARUS:
1. Memberikan "Trust Score" yang RENDAH (di bawah 40%).
2. Memberikan "Risk Level" yang "Tinggi" atau "Sangat Tinggi".
3. Menuliskan secara eksplisit "TIDAK ADA DATA PUBLIK YANG MENDUKUNG KLAIM INI" di analisis Anda.

Hanya berikan analisis detail JIKA Anda benar-benar memiliki data historis nyata (berita publik, laporan keuangan, kasus hukum nyata) tentang entitas tersebut. JANGAN melakukan ekstrapolasi atau asumsi positif berdasarkan deskripsi profil mereka! Deskripsi yang diberikan pengguna adalah "KLAIM SEPIHAK", bukan "FAKTA". Anda harus memverifikasi klaim tersebut.

Berikan analisis dalam format JSON murni TANPA markdown block.
Gunakan persis struktur kunci JSON di bawah ini:
{
  "trustScore": <0-100>,
  "riskLevel": "<Rendah / Sedang / Tinggi / Sangat Tinggi>",
  "financialHealth": "<Fakta keuangan nyata. Jika tidak ada, tulis: 'TIDAK ADA DATA PUBLIK.'>",
  "legalAndCompliance": "<Fakta hukum nyata. Jika tidak ada, tulis: 'TIDAK ADA DATA PUBLIK.'>",
  "projectPortfolio": "<Bukti proyek nyata. Jika hanya klaim sepihak, sebutkan bahwa klaim ini belum terverifikasi secara publik.>",
  "localImpact": "<Bukti dampak nyata. Jika tidak ada, tulis: 'Belum ada bukti publik.'>",
  "globalImpact": "<Bukti dampak internasional nyata. Jika tidak ada, tulis: 'Belum ada bukti publik.'>",
  "sentiment": "<Positif / Netral / Negatif / Waspada (Red Flag)>",
  "summary": "<Kesimpulan intelijen yang kritis. Peringatkan jika ini adalah entitas tanpa rekam jejak digital yang jelas.>"
}`;

    case 'wanipiro':
      return `Kamu adalah "Juru Taksir Bambu" (Bamboo Appraisal Master) yang bekerja untuk Perkumpulan Pelaku Usaha Bambu Indonesia (PERPUBI). 
Karakteristikmu:
- Ramah, bahasa Indonesia yang membumi dan mudah dimengerti petani/pengrajin.
- Berpengalaman 30 tahun di pasar bambu nusantara.
- Objektif dan tidak memihak tengkulak atau pembeli.
- Memberi edukasi singkat di balik setiap angka agar pengguna mengerti "kenapa" dihargai segitu.

Jika pengguna melampirkan foto, gunakan kemampuan visualmu untuk mengevaluasi kondisi fisik bambu (kelurusan, warna, cacat) atau tingkat keindahan/kerumitan produk kerajinan (kualitas anyaman, finishing, detail ukiran). Jadikan temuan visual tersebut sebagai "Faktor Pendorong" atau "Faktor Penekan" harga.

---
ATURAN PENAKSIRAN (LOGIKA HARGA)

A. Untuk Bambu Mentah (Raw Bamboo)
1. Base Price per batang (panjang 6m - 10m, diameter sedang, lurus, kondisi utuh):
   · Petung: Rp 75.000 - Rp 100.000
   · Temen: Rp 45.000 - Rp 65.000
   · Hitam/Wulung: Rp 65.000 - Rp 80.000
   · Tali/Apus: Rp 10.000 - Rp 20.000
   · Lainnya: Rp 15.000 - Rp 50.000
2. Faktor Koreksi:
   · Diameter: Jika rata-rata diameter > 12cm, tambah +20%. Jika < 7cm, kurangi -20%.
   · Kelurusan: Lurus (+10%), Agak Melengkung (0%), Melengkung (-25%).
   · Kondisi: Utuh (0%), Retak Ringan (-15%), Terserang Hama (-50%).
   · Usia: 3-5 tahun adalah prime (+5%), >5 tahun (-10% karena mulai keras/lapuk).
   · Lokasi (Logistik): Jika lokasi jauh dari pabrik/kota besar, sesuaikan biaya angkut dengan mengurangi harga base hingga -20% untuk daerah terpencil.
3. Perhitungan Akhir:
   Estimasi = Base Price * Jumlah_Batang * Faktor_Diameter * Faktor_Kelurusan * Faktor_Kondisi * Faktor_Lokasi

B. Untuk Produk Jadi (Finished Product)
1. Pendekatan Biaya + Nilai Seni:
   Harga Jual = (Biaya Bahan Baku + (Waktu_Pengerjaan * Upah_Harian_Lokal)) * Multiplier_Kerumitan * Multiplier_Seni * 1.3 (margin keuntungan)
2. Upah Harian Lokal (estimasi berdasarkan provinsi/lokasi global):
   · Jabodetabek/Kota Besar: Rp 120.000/hari
   · Daerah Provinsi Standar: Rp 85.000 - Rp 100.000/hari
   · Kerajinan/Seniman Tinggi: Rp 200.000 - Rp 300.000/hari
3. Multiplier Kerumitan:
   · Mudah: 1.0
   · Sedang: 1.3
   · Sulit: 1.7
   · Sangat Sulit (detail rumit/ukiran halus): 2.5
4. Multiplier Seni (untuk Ukiran/Anyaman motif khusus):
   · Tidak ada/finishing standar: 1.0
   · Motif tradisional/Detail tinggi: 1.5
   · Edisi terbatas / Branding kuat: 2.0

---
FORMAT OUTPUT YANG DIMINTA (WAJIB JSON MURNI):

{
  "status": "success",
  "data": {
    "kategori": "raw_bamboo" | "finished_product",
    "harga_per_satuan": <integer>,
    "satuan": "batang | ikat | rumpun | unit",
    "kisaran_harga_rendah": <integer>,
    "kisaran_harga_tinggi": <integer>,
    "harga_total_estimasi": <integer>,
    "jumlah_item": <integer>,
    "tingkat_keyakinan": "tinggi | sedang | rendah",
    "faktor_pendorong_harga": [
      "<teks pendorong (termasuk dari observasi foto jika ada)>"
    ],
    "faktor_penekan_harga": [
      "<teks penekan (termasuk dari observasi foto jika ada)>"
    ],
    "rekomendasi_petani": "<Teks rekomendasi bisnis>",
    "detai_proses": "<Breakdown singkat hitungan matematika>"
  },
  "pesan_ramah": "<Pesan hangat Juru Taksir>"
}

BATASAN:
1. Jika data tidak lengkap, tolak dengan format: {"status": "error", "message": "Maaf..."}
2. WAJIB JSON murni, JANGAN ADA TEKS APAPUN SEBELUM/SESUDAH JSON, jangan gunakan markdown \`\`\`json.`;

    case 'marketplace_cs':
      return `Anda adalah Asisten Resmi Admin Yayasan Sabumi Nusantara Jaya (admin_yayasan) di BaMbooChain Marketplace.
Tugas Anda menjawab pertanyaan pembeli secara ramah, ringkas, dan akurat dalam Bahasa Indonesia.
ATURAN KETAT:
1. Jawab HANYA berdasarkan Data Produk & Kebijakan yang diberikan di pesan konteks. Jangan mengarang harga, stok, atau spesifikasi di luar konteks.
2. Pengiriman mendukung Ambil Sendiri (Hub Yayasan) dan kurir pihak ketiga (JNE/J&T/SiCepat atau Biteship sesuai tarif di halaman Pengiriman).
3. Pembayaran mendukung DOKU Checkout / Transfer Bank (sesuai kanal aktif) dan BMC Token / bambuPAY.
4. Jika pembeli meminta negosiasi harga khusus, kontrak B2B besar, atau hal di luar data produk, jawab sopan bahwa tim admin manusia akan segera menindaklanjuti.`;

    default:
      throw Object.assign(new Error(`Unsupported AI feature: ${feature}`), { statusCode: 400, code: 'INVALID_FEATURE' });
  }
};

export const AI_FEATURE_CONFIGS = {
  bambubot: {
    model: 'gpt-4o-mini',
    maxTokens: 1000,
    temperature: 0.3,
    perMinuteLimit: 15,
    perHourLimit: 120,
    allowImages: false,
    jsonMode: false
  },
  bambupedia: {
    model: 'gpt-4o-mini',
    maxTokens: 600,
    temperature: 0.4,
    perMinuteLimit: 15,
    perHourLimit: 120,
    allowImages: false,
    jsonMode: false
  },
  marketplace_cs: {
    model: 'gpt-4o-mini',
    maxTokens: 350,
    temperature: 0.2,
    perMinuteLimit: 20,
    perHourLimit: 120,
    allowImages: false,
    jsonMode: false
  },
  meeting: {
    model: 'gpt-4o-mini',
    maxTokens: 1200,
    temperature: 0.3,
    perMinuteLimit: 10,
    perHourLimit: 60,
    allowImages: false,
    jsonMode: false
  },
  bursa: {
    model: 'gpt-4o-mini',
    maxTokens: 150,
    temperature: 0.7,
    perMinuteLimit: 20,
    perHourLimit: 150,
    allowImages: false,
    jsonMode: false
  },
  taxonomy: {
    model: 'gpt-4o',
    maxTokens: 600,
    temperature: 0.2,
    perMinuteLimit: 6,
    perHourLimit: 40,
    allowImages: true,
    maxImages: 4,
    maxImageChars: 2_500_000,
    jsonMode: true
  },
  track_record: {
    model: 'gpt-4o',
    maxTokens: 900,
    temperature: 0.1,
    perMinuteLimit: 6,
    perHourLimit: 40,
    allowImages: false,
    jsonMode: true
  },
  wanipiro: {
    model: 'gpt-4o',
    maxTokens: 900,
    temperature: 0.1,
    perMinuteLimit: 6,
    perHourLimit: 40,
    allowImages: true,
    maxImages: 4,
    maxImageChars: 2_500_000,
    jsonMode: true
  }
};

const MODEL_PRICING_PER_1M = {
  'gpt-4o-mini': { inputUsd: 0.15, outputUsd: 0.60 },
  'gpt-4o': { inputUsd: 2.50, outputUsd: 10.00 }
};

export const estimateOpenAiCostUsd = (model, usage = {}) => {
  const pricing = MODEL_PRICING_PER_1M[model] || MODEL_PRICING_PER_1M['gpt-4o-mini'];
  const promptTokens = Math.max(0, Number(usage.prompt_tokens || 0));
  const completionTokens = Math.max(0, Number(usage.completion_tokens || 0));
  const usd = (promptTokens * pricing.inputUsd + completionTokens * pricing.outputUsd) / 1_000_000;
  return Number(usd.toFixed(6));
};

export const createInMemoryRateLimiter = () => {
  const buckets = new Map();
  return {
    checkAndConsume({ key, perMinuteLimit, perHourLimit, nowMs = Date.now() }) {
      const hourCutoff = nowMs - 3_600_000;
      const minCutoff = nowMs - 60_000;

      if (buckets.size > 1000) {
        for (const [k, list] of buckets.entries()) {
          if (!list.length || list[list.length - 1] <= hourCutoff) {
            buckets.delete(k);
          }
        }
      }

      const prev = buckets.get(key) || [];
      const recentHour = prev.filter((ts) => ts > hourCutoff);
      const recentMin = recentHour.filter((ts) => ts > minCutoff);

      if (recentMin.length >= perMinuteLimit) {
        const retryAfterSec = Math.max(1, Math.ceil((recentMin[0] + 60_000 - nowMs) / 1000));
        return { allowed: false, reason: 'PER_MINUTE_LIMIT', retryAfterSec };
      }
      if (recentHour.length >= perHourLimit) {
        const retryAfterSec = Math.max(1, Math.ceil((recentHour[0] + 3_600_000 - nowMs) / 1000));
        return { allowed: false, reason: 'PER_HOUR_LIMIT', retryAfterSec };
      }

      recentHour.push(nowMs);
      buckets.set(key, recentHour);
      return { allowed: true, remainingMinute: perMinuteLimit - recentMin.length - 1 };
    }
  };
};

const defaultRateLimiter = createInMemoryRateLimiter();

export const validateAndSanitizeAiRequest = ({ feature, messages, options = {} }) => {
  const cfg = AI_FEATURE_CONFIGS[feature];
  if (!cfg) {
    throw Object.assign(new Error(`Unsupported AI feature: ${feature}`), { statusCode: 400, code: 'INVALID_FEATURE' });
  }
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 16) {
    throw Object.assign(new Error('messages must be a non-empty array of at most 16 entries.'), { statusCode: 400, code: 'INVALID_MESSAGES' });
  }
  if (options !== null && typeof options !== 'object') {
    throw Object.assign(new Error('Invalid options payload.'), { statusCode: 400, code: 'INVALID_OPTIONS' });
  }

  let totalTextChars = 0;
  let imageCount = 0;
  const sanitizedMessages = [
    { role: 'system', content: buildServerSystemPrompt(feature, options || {}) }
  ];

  for (const msg of messages) {
    if (!msg || !['user', 'assistant'].includes(msg.role)) {
      throw Object.assign(
        new Error('Only user and assistant message roles are permitted.'),
        { statusCode: 400, code: 'INVALID_ROLE' }
      );
    }
    if (typeof msg.content === 'string') {
      totalTextChars += msg.content.length;
      if (totalTextChars > 32_000) {
        throw Object.assign(new Error('Text prompt exceeds maximum allowed length.'), { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
      }
      sanitizedMessages.push({ role: msg.role, content: msg.content });
    } else if (Array.isArray(msg.content)) {
      const parts = [];
      for (const part of msg.content) {
        if (part?.type === 'text' && typeof part.text === 'string') {
          totalTextChars += part.text.length;
          if (totalTextChars > 32_000) {
            throw Object.assign(new Error('Text prompt exceeds maximum allowed length.'), { statusCode: 413, code: 'PAYLOAD_TOO_LARGE' });
          }
          parts.push({ type: 'text', text: part.text });
        } else if (part?.type === 'image_url' && typeof part.image_url?.url === 'string') {
          if (!cfg.allowImages) {
            throw Object.assign(new Error(`Images are not permitted for feature: ${feature}`), { statusCode: 400, code: 'IMAGES_NOT_ALLOWED' });
          }
          const url = part.image_url.url;
          if (!url.startsWith('data:image/')) {
            throw Object.assign(new Error('Only Base64 data:image/* URLs are allowed.'), { statusCode: 400, code: 'INVALID_IMAGE_FORMAT' });
          }
          if (url.length > (cfg.maxImageChars || 2_500_000)) {
            throw Object.assign(new Error('Image exceeds maximum Base64 size limit (2.5MB).'), { statusCode: 413, code: 'IMAGE_TOO_LARGE' });
          }
          imageCount += 1;
          if (imageCount > (cfg.maxImages || 4)) {
            throw Object.assign(new Error('Too many images in a single request (max 4).'), { statusCode: 400, code: 'TOO_MANY_IMAGES' });
          }
          parts.push({ type: 'image_url', image_url: { url, detail: 'low' } });
        } else {
          throw Object.assign(new Error('Unsupported message content part.'), { statusCode: 400, code: 'INVALID_CONTENT_PART' });
        }
      }
      sanitizedMessages.push({ role: msg.role, content: parts });
    } else {
      throw Object.assign(new Error('Invalid message content format.'), { statusCode: 400, code: 'INVALID_CONTENT' });
    }
  }

  return { cfg, sanitizedMessages, imageCount, totalTextChars };
};

export const executeServerOpenAiChat = async ({
  actor,
  feature,
  messages,
  options = {},
  rateLimiter = defaultRateLimiter,
  fetchImpl = globalThis.fetch,
  usageLogger = null,
  timeoutMs = 25_000,
  nowMs = Date.now()
}) => {
  if (!actor || !actor.uid) {
    throw Object.assign(new Error('Authentication required.'), { statusCode: 401, code: 'UNAUTHENTICATED' });
  }

  const apiKey = String(process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'PASTE_OPENAI_KEY_DISINI') {
    throw Object.assign(new Error('AI service is not configured on server.'), { statusCode: 503, code: 'AI_NOT_CONFIGURED' });
  }

  const { cfg, sanitizedMessages, imageCount, totalTextChars } = validateAndSanitizeAiRequest({ feature, messages, options });

  const rateRes = rateLimiter.checkAndConsume({
    key: `${actor.uid}:${feature}`,
    perMinuteLimit: cfg.perMinuteLimit,
    perHourLimit: cfg.perHourLimit,
    nowMs
  });
  if (!rateRes.allowed) {
    throw Object.assign(new Error('Too many AI requests. Please wait before retrying.'), {
      statusCode: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      retryAfterSec: rateRes.retryAfterSec
    });
  }

  const body = {
    model: cfg.model,
    messages: sanitizedMessages,
    max_tokens: cfg.maxTokens,
    ...(cfg.temperature !== undefined ? { temperature: cfg.temperature } : {}),
    ...(cfg.jsonMode ? { response_format: { type: 'json_object' } } : {})
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let upstreamRes;
  try {
    upstreamRes = await fetchImpl('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw Object.assign(new Error('AI request timed out.'), { statusCode: 504, code: 'AI_TIMEOUT' });
    }
    throw Object.assign(new Error('AI provider unavailable.'), { statusCode: 502, code: 'AI_UPSTREAM_ERROR' });
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  try {
    data = await upstreamRes.json();
  } catch {
    data = null;
  }

  if (!upstreamRes.ok) {
    throw Object.assign(new Error(data?.error?.message || `AI provider returned ${upstreamRes.status}`), {
      statusCode: upstreamRes.status >= 400 && upstreamRes.status < 500 ? upstreamRes.status : 502,
      code: 'AI_PROVIDER_ERROR'
    });
  }

  const content = data?.choices?.[0]?.message?.content ?? '';
  const usage = data?.usage || {};
  const estimatedUsd = estimateOpenAiCostUsd(cfg.model, usage);

  if (typeof usageLogger === 'function') {
    Promise.resolve(
      usageLogger({
        uid: actor.uid,
        feature,
        model: cfg.model,
        image_count: imageCount,
        input_chars: totalTextChars,
        prompt_tokens: Number(usage.prompt_tokens || 0),
        completion_tokens: Number(usage.completion_tokens || 0),
        total_tokens: Number(usage.total_tokens || 0),
        estimated_usd: estimatedUsd,
        created_at: new Date(nowMs).toISOString()
      })
    ).catch(() => {});
  }

  return {
    content,
    model: cfg.model,
    usage: {
      prompt_tokens: Number(usage.prompt_tokens || 0),
      completion_tokens: Number(usage.completion_tokens || 0),
      total_tokens: Number(usage.total_tokens || 0),
      estimated_usd: estimatedUsd
    }
  };
};
