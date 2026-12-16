import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { BookOpen, GraduationCap, Award, PlayCircle, Clock, ShieldCheck, DownloadCloud, Lock, User, FileText, X, Sparkles, Calendar, ChevronLeft, ChevronRight, Heart, Share2, Send, MessageSquare, Gift, UploadCloud, Edit3, Trash2, Search } from 'lucide-react';
import { useAuth, isUserAdminAccount, isUserKycVerified } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { db, storage } from '../../firebase/config';
import { ref, uploadString, getDownloadURL } from 'firebase/storage';
import { collection, onSnapshot, doc, addDoc, updateDoc, setDoc, deleteDoc, query, orderBy, serverTimestamp, arrayUnion, arrayRemove, increment, getDoc, getDocs, where } from 'firebase/firestore';
import ShareModal from '../../components/ShareModal';
import { getPublicProductionOrigin } from '../../utils/shareUrl';
import { useArticles } from '../../hooks/useFirestoreQueries';
import { getAssetUrl } from '../../utils/assets';
import { createKnowledgeItem } from '../../utils/knowledgeService';
import { startEngineDokuCheckout, startDirectIpaymuCheckout, startDirectMidtransCheckout } from '../../services/paymentEngineClient';
import PaymentHistoryPanel from '../../components/PaymentHistoryPanel';

const compressImage = (base64Str, maxWidth = 800, maxHeight = 800, quality = 0.6) => {
  return new Promise((resolve) => {
    const img = new Image();
    img.src = base64Str;
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      if (width > height) {
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(base64Str);
  });
};

const DEFAULT_ARTICLES = [
  {
    id: 1,
    title: "Fisiologi Aliran Air dan Struktur Pembuluh Kapiler Bambu Petung",
    author: "Prof. Dr. Ir. Hariadi Kusuma",
    role: "Pakar Silvikultur & Peneliti Utama Sabumi",
    avatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=hariadi",
    excerpt: "Studi mendalam mengenai efisiensi transportasi air mikroskopis pada serat bambu Dendrocalamus asper dan implikasinya terhadap kekuatan lentur alami.",
    content: `Bambu Petung (Dendrocalamus asper) merupakan salah satu jenis bambu terbesar di dunia yang memiliki kekuatan struktural luar biasa. Secara biologis, keunggulan ini didukung oleh struktur anatomi berkas pengangkut kapiler (vascular bundles) yang sangat rapat di bagian kulit luar (cortex) dan merenggang di bagian dalam.

Aliran air (getah) kapiler pada bambu hidup bergerak sangat dinamis melalui pembuluh kayu (xylem). Ketika bambu ditebang, kelembapan kapiler ini meninggalkan rongga mikro yang sangat banyak. Jika proses pengeringan dilakukan dengan benar, rongga kapiler kosong ini bertindak sebagai peredam tekanan elastis alami yang sangat kuat.

Dari sudut pandang mekanika material, rasio kekuatan tarik terhadap berat jenis (tensile strength-to-weight ratio) dari jaringan kapiler luar bambu petung bahkan mengungguli baja struktural biasa. Pengetahuan mengenai anatomi pembuluh ini sangat krusial dalam menentukan arah pemotongan serat untuk menjaga elastisitas alami bambu saat menerima beban struktural bentang lebar.`,
    readTime: "5 Menit Baca",
    date: "12 Mei 2026",
    timestamp: 1778544000000,
    approved: true
  },
  {
    id: 2,
    title: "Kearifan Lokal Pengawetan Bambu Alami via Perendaman Air Mengalir",
    author: "Abah Ujang Winata",
    role: "Master Pengrajin Tradisional Kasepuhan Cibarani",
    avatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=ujang",
    excerpt: "Metode tradisional warisan leluhur Sunda dalam menetralkan kadar glukosa dan pati bambu demi mencegah serangan bubuk kayu secara permanen.",
    content: `Sejak berabad-abad lalu, leluhur kami di Kasepuhan Cibarani telah menggunakan hukum alam untuk mengawetkan bambu tanpa bahan kimia beracun. Metode ini disebut 'Kemiri' or perendaman air lumpur mengalir.

Bambu segar yang baru ditebang memiliki kadar pati dan gula alami yang sangat disukai oleh kumbang bubuk (Dinoderus minutus). Jika pati ini dibiarkan, bambu akan hancur menjadi bubuk dalam waktu kurang dari dua tahun. 

Dengan merendam bambu di air lumpur pesawahan atau sungai berarus lambat selama 3 hingga 6 bulan, terjadi proses fermentasi anaerobik alami. Mikroorganisme air memakan habis kadar pati dan glukosa di dalam pori-pori bambu dan mengubahnya menjadi asam organik. Setelah masa perendaman selesai, serat bambu menjadi hambar, keras, dan tidak akan pernah lagi disentuh oleh serangga perusak selamanya.`,
    readTime: "4 Menit Baca",
    date: "08 Mei 2026",
    timestamp: 1778284800000,
    approved: true
  },
  {
    id: 3,
    title: "Laju Penyerapan Karbon Spesifik Rumpun Gigantochloa apus (Bambu Tali)",
    author: "Dr. Elizabeth Wong",
    role: "Pakar Ekologi Karbon Global & Konsultan ESG",
    avatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=elizabeth",
    excerpt: "Kuantifikasi matematis biomassa bambu tali dalam menyerap karbon dioksida atmosfer dan kontribusinya terhadap pasar karbon internasional.",
    content: `Bambu Tali (Gigantochloa apus) bukan sekadar tanaman biasa, ia adalah mesin penyerap karbon alami tercepat di daratan. Melalui penelitian empiris tim ekologi kami di area konservasi Jawa Barat, satu hektar tanaman bambu tali mampu mengunci hingga 35-40 ton karbon dioksida (CO2) per tahun.

Kecepatan penyerapan ini didorong oleh pertumbuhan sistem rimpang (rhizome) simpodial yang eksponensial. Ketika rebung baru muncul, tanaman menyerap karbon atmosfer dengan laju luar biasa untuk membangun dinding selulosa dalam 120 hari pertama masa hidupnya.

Di pasar karbon sukarela (Voluntary Carbon Market), penanaman terkelola bambu tali menghasilkan sertifikasi kredit karbon bernilai tinggi. Investasi pada penanaman rumpun bambu ini tidak hanya merestorasi lingkungan kritis lokal, tetapi juga menghasilkan dampak finansial nyata bagi masyarakat adat mitra melalui monetisasi emisi hijau secara on-chain.`,
    readTime: "6 Menit Baca",
    date: "02 Mei 2026",
    timestamp: 1777766400000,
    approved: true
  },
  {
    id: 4,
    title: "Integrasi Sambungan Baut Ganda pada Konstruksi Kuda-Kuda Bambu",
    author: "Rian Hidayat, S.Ars.",
    role: "Arsitek Hijau & Pelopor Blockbamboo",
    avatar: "https://api.dicebear.com/7.x/avataaars/svg?seed=rian",
    excerpt: "Rekayasa mekanika sambungan modern untuk mengatasi kelemahan retak pecah ujung serat bambu pada konstruksi bangunan.",
    content: `Tantangan terbesar menggunakan bambu bulat dalam arsitektur modern adalah titik sambungan. Bambu memiliki kekuatan sejajar serat yang sangat tinggi, namun kekuatan tegak lurus seratnya sangat lemah, sehingga rentan pecah jika dibor dan dipasang baut secara langsung.

Solusi rekayasa modern yang kami kembangkan adalah metode 'Sambungan Mortar Pengisi'. Pada bagian ujung bambu yang akan disatukan dengan baut baja, rongga bambu diisi dengan adukan semen non-susut (non-shrink grout) berkualitas tinggi atau resin epoksi yang dicampur serat bambu halus.

Setelah mortar mengeras, lubang baut baru dibor menembus adukan tersebut. Saat konstruksi menerima beban geser, baut baja akan menekan dinding semen pengisi, bukan dinding serat bambu secara langsung. Teknik ini meningkatkan kekuatan geser sambungan hingga 400% dan memungkinkan arsitek mendesain kuda-kuda bentang lebar modern hingga 25 meter secara aman dan estetis.`,
    readTime: "5 Menit Baca",
    date: "28 April 2026",
    timestamp: 1777420800000,
    approved: true
  }
];

const getArticleTime = (art) => {
  if (!art) return 0;
  if (art.timestamp) {
    if (typeof art.timestamp.toMillis === 'function') return art.timestamp.toMillis();
    if (typeof art.timestamp === 'number') return art.timestamp;
    if (art.timestamp.seconds) return art.timestamp.seconds * 1000;
  }
  if (typeof art.id === 'string' && art.id.startsWith('art_')) {
    const num = parseInt(art.id.replace('art_', ''), 10);
    if (!isNaN(num)) return num;
  }
  if (art.date) {
    const parsed = Date.parse(art.date);
    if (!isNaN(parsed)) return parsed;
  }
  return 0;
};

const AcademyPage = () => {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { user, setIsAuthModalOpen, setAuthModalInitialTab, submitArticle, updateArticle, giftBmc } = useAuth();

  const isUserAdmin = Boolean(isUserAdminAccount(user));
  const isKycVerifiedOrAdmin = Boolean(isUserAdmin || isUserKycVerified(user));
  const { data: articles = [] } = useArticles();
  const [searchQuery, setSearchQuery] = useState("");
  const [isGlobalMode, setIsGlobalMode] = useState(false);
  const [globalResults, setGlobalResults] = useState([]);
  const [isSearchingGlobal, setIsSearchingGlobal] = useState(false);

  // Memoize all articles sorted with newest first
  const allArticles = React.useMemo(() => {
    return [
      ...DEFAULT_ARTICLES,
      ...(articles || []).filter(art => art.approved !== 'rejected')
    ].sort((a, b) => getArticleTime(b) - getArticleTime(a));
  }, [articles]);

  useEffect(() => {
    if (!isGlobalMode) return;
    if (searchQuery.trim().length < 3) {
      setGlobalResults([]);
      return;
    }
    const timeoutId = setTimeout(async () => {
      setIsSearchingGlobal(true);
      try {
        const response = await fetch(`https://api.openalex.org/works?search=${encodeURIComponent(searchQuery)}+bamboo`);
        const data = await response.json();
        setGlobalResults(data.results || []);
      } catch (err) {
        console.error("OpenAlex Search Error:", err);
      } finally {
        setIsSearchingGlobal(false);
      }
    }, 800);
    return () => clearTimeout(timeoutId);
  }, [searchQuery, isGlobalMode]);
  
  // Course Modal States
  const [isCourseModalOpen, setIsCourseModalOpen] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [courseForm, setCourseForm] = useState({
    namaLengkap: user ? (user.name || user.username || '') : '',
    usernameChat: '',
    agreeTnC: false
  });

  useEffect(() => {
    if (user && !courseForm.namaLengkap) {
      setCourseForm(prev => ({ ...prev, namaLengkap: user.name || user.username || '' }));
    }
  }, [user]);

  const handleStartLearn = (course) => {
    setSelectedCourse(course);
    setIsCourseModalOpen(true);
  };

  const handleSubmitCourse = async (e) => {
    e.preventDefault();
    if (!courseForm.namaLengkap || !courseForm.usernameChat || !courseForm.agreeTnC) {
      alert("⚠️ Harap lengkapi semua data dan setujui Syarat & Ketentuan.");
      return;
    }
    
    // Jika ini adalah modul dinamis (punya id firestore dan pdf)
    if (selectedCourse?.id && selectedCourse?.pdf) {
      if (!user) {
        alert("⚠️ Anda harus login untuk mendaftar kelas ini.");
        return;
      }
      try {
        const courseRef = doc(db, "academy_courses", selectedCourse.id);
        await updateDoc(courseRef, {
          enrolledUsers: arrayUnion(user.id),
          students: increment(1)
        });
        alert("✅ Pendaftaran berhasil! Anda kini memiliki akses ke modul ini.");
        setIsCourseModalOpen(false);
      } catch (err) {
        console.error("Gagal mendaftar:", err);
        alert("❌ Terjadi kesalahan saat mendaftar.");
      }
    } else {
      // Modul statis / bawaan (redirect ke bamboochat)
      alert("✅ Pendaftaran berhasil! Anda akan diarahkan ke kelas.");
      setIsCourseModalOpen(false);
      setTimeout(() => {
        window.open("https://www.bamboochat.click/login", "_blank");
      }, 100);
    }
  };

  // Dynamic Courses (Uploaded Modules)
  const [dynamicCourses, setDynamicCourses] = useState([]);
  const [isUploadCourseModalOpen, setIsUploadCourseModalOpen] = useState(false);
  const [newDynamicCourseForm, setNewDynamicCourseForm] = useState({
    title: '',
    tutor: '',
    usernameChat: '',
    cover: '',
    pdf: ''
  });
  const [isEditCourseModalOpen, setIsEditCourseModalOpen] = useState(false);
  const [editDynamicCourseForm, setEditDynamicCourseForm] = useState({
    id: '',
    title: '',
    tutor: '',
    usernameChat: '',
    cover: '',
    pdf: ''
  });

  // Premium Materials States
  const [premiumMaterials, setPremiumMaterials] = useState([]);
  const [isUploadMatModalOpen, setIsUploadMatModalOpen] = useState(false);
  const [isEditMatModalOpen, setIsEditMatModalOpen] = useState(false);
  const [newMatForm, setNewMatForm] = useState({
    title: '',
    tag: 'Pustaka Relawan Hijau',
    desc: '',
    cover: '',
    pdf: '',
    downloadName: ''
  });
  const [editMatForm, setEditMatForm] = useState({
    id: '',
    title: '',
    tag: 'Pustaka Relawan Hijau',
    desc: '',
    cover: '',
    pdf: '',
    downloadName: ''
  });
  const [isUploading, setIsUploading] = useState(false);

  const [customTagNew, setCustomTagNew] = useState('');
  const [customTagEdit, setCustomTagEdit] = useState('');

  // Premium Material Interactions
  const [expandedComments, setExpandedComments] = useState({});
  const [commentInputs, setCommentInputs] = useState({});
  const [giftMatId, setGiftMatId] = useState(null);
  const [giftAmounts, setGiftAmounts] = useState({});
  const [giftingMatIds, setGiftingMatIds] = useState({});

  // Sync Dynamic Courses from Firestore
  useEffect(() => {
    const qCourses = query(collection(db, "academy_courses"), orderBy("timestamp", "desc"));
    const unsubCourses = onSnapshot(qCourses, (snap) => {
      const docs = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setDynamicCourses(docs);
    }, (err) => console.error("Error syncing academy courses:", err));
    return () => unsubCourses();
  }, []);

  // Sync Premium Materials from Firestore
  useEffect(() => {
    const q = query(collection(db, "premium_materials"), orderBy("timestamp", "desc"));
    const unsub = onSnapshot(q, async (snap) => {
      const rawMats = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      
      // Filter duplicates by title
      const uniqueMatsMap = new Map();
      rawMats.forEach(mat => {
        const key = (mat.title || "").toLowerCase().trim();
        if (!uniqueMatsMap.has(key)) {
          uniqueMatsMap.set(key, mat);
        }
      });
      const mats = Array.from(uniqueMatsMap.values());
      
      setPremiumMaterials(mats);
      
      // Auto-insert BaMbooChain.pdf if it doesn't exist in Firestore
      const hasWhitepaper = mats.some(m => m.pdf === "/BaMbooChain.pdf");
      if (!hasWhitepaper && snap.docs.length > 0) {
        let adminUid = "admin_default_id";
        let adminName = "Admin";
        let adminUsername = "albantani";
        try {
          const usersRef = collection(db, "users");
          const q1 = query(usersRef, where("username", "==", "albantani"));
          const snap1 = await getDocs(q1);
          if (!snap1.empty) {
            adminUid = snap1.docs[0].id;
            adminName = snap1.docs[0].data().name || "Admin";
            adminUsername = "albantani";
          }
        } catch (err) {
          console.error("Error loading admin for auto-insert:", err);
        }
        try {
          await addDoc(collection(db, "premium_materials"), {
            title: "BaMbooChain: Web3 Green Bamboo Ecosystem Whitepaper",
            tag: "Whitepaper Resmi",
            cover: getAssetUrl("BaMbooChain_BMC.png"),
            pdf: "/BaMbooChain.pdf",
            downloadName: "BaMbooChain.pdf",
            desc: "Whitepaper resmi ekosistem BaMbooChain. Panduan komprehensif tentang tokenomics token BMC, integrasi IoT sensor bambu, kredit karbon on-chain, serta model pelestarian hutan bambu Kasepuhan Cibarani & Taman Daun Lembata.",
            userId: adminUid,
            author: adminName,
            username: adminUsername,
            likes: [],
            sharesCount: 0,
            comments: [],
            gifts: [],
            timestamp: new Date().getTime()
          });
        } catch (err) {
          console.error("Error auto-inserting whitepaper:", err);
        }
      }
      
      if (snap.empty) {
        initializeDefaultPremiumMaterials();
      }
    }, (err) => console.error("Error syncing premium materials:", err));
    
    return () => unsub();
  }, []);

  const initializeDefaultPremiumMaterials = async () => {
    let adminUid = "admin_default_id";
    let adminName = "Admin";
    let adminUsername = "albantani";
    try {
      const usersRef = collection(db, "users");
      const q1 = query(usersRef, where("username", "==", "albantani"));
      const snap1 = await getDocs(q1);
      if (!snap1.empty) {
        adminUid = snap1.docs[0].id;
        adminName = snap1.docs[0].data().name || "Admin";
        adminUsername = "albantani";
      } else {
        const q2 = query(usersRef, where("username", "==", "admin_yayasan"));
        const snap2 = await getDocs(q2);
        if (!snap2.empty) {
          adminUid = snap2.docs[0].id;
          adminName = snap2.docs[0].data().name || "Admin";
          adminUsername = "admin_yayasan";
        }
      }
    } catch (err) {
      console.error("Error searching admin:", err);
    }

    const defaultMaterials = [
      {
        title: "BaMbooChain: Web3 Green Bamboo Ecosystem Whitepaper",
        tag: "Whitepaper Resmi",
        cover: getAssetUrl("BaMbooChain_BMC.png"),
        pdf: "/BaMbooChain.pdf",
        downloadName: "BaMbooChain.pdf",
        desc: "Whitepaper resmi ekosistem BaMbooChain. Panduan komprehensif tentang tokenomics token BMC, integrasi IoT sensor bambu, kredit karbon on-chain, serta model pelestarian hutan bambu Kasepuhan Cibarani & Taman Daun Lembata.",
        userId: adminUid,
        author: adminName,
        username: adminUsername,
        likes: [],
        sharesCount: 0,
        comments: [],
        gifts: [],
        timestamp: new Date().getTime()
      },
      {
        title: "Pedoman Konstruksi Bambu untuk Relawan",
        tag: "Pustaka Relawan Hijau",
        cover: getAssetUrl("assets/pedoman/cbsr.jpg"),
        pdf: "./assets/pedoman/bsr.pdf",
        downloadName: "Pedoman_Konstruksi_Bambu_Relawan.pdf",
        desc: "Buku panduan praktis terlengkap yang dirancang khusus bagi para relawan, pembangun, dan pegiat lingkungan untuk memahami dasar-dasar kekuatan bambu, metode penyambungan, perawatan bahan, hingga teknik perakitan struktur modular ramah lingkungan di lapangan. Dapatkan wawasan aplikatif langsung dari para master konstruksi bambu Nusantara.",
        userId: adminUid,
        author: adminName,
        username: adminUsername,
        likes: [],
        sharesCount: 0,
        comments: [],
        gifts: [],
        timestamp: new Date().getTime() - 100
      },
      {
        title: "Rencana Bisnis Industri Bambu Terintegrasi",
        tag: "Panduan Strategis Bisnis",
        cover: getAssetUrl("assets/pedoman/ibt.jpeg"),
        pdf: "./assets/pedoman/ibt.pdf",
        downloadName: "Rencana_Bisnis_Industri_Bambu_Terintegrasi.pdf",
        desc: "Materi Rencana Bisnis Industri Bambu Terintegrasi menjelaskan konsep pengembangan ekosistem bambu dari hulu hingga hilir, mulai dari pembibitan, penanaman, pengolahan bahan baku, hingga produk bernilai tinggi seperti bambu laminasi, strand woven bamboo, konstruksi, energi, pangan, dan tekstil. Materi ini menekankan bahwa bambu adalah “emas hijau” masa depan yang mampu mendukung ekonomi berkelanjutan, pelestarian lingkungan, serta pencapaian SDGs melalui industri berbasis masyarakat dan teknologi.\n\nKonsep ini juga memperlihatkan peluang pasar bambu dunia, inovasi produk, proses pengawetan dan manufaktur bambu modern, hingga model bisnis industri bambu terintegrasi yang menghubungkan pelestarian alam, pemberdayaan masyarakat, dan industri hijau berkelanjutan.",
        userId: adminUid,
        author: adminName,
        username: adminUsername,
        likes: [],
        sharesCount: 0,
        comments: [],
        gifts: [],
        timestamp: new Date().getTime() - 1000
      },
      {
        title: "Pitchdeck Bamboo 4.0",
        tag: "Transformasi Digital & Investasi",
        cover: getAssetUrl("assets/pedoman/bamboo4.0.jpeg"),
        pdf: "./assets/pedoman/bamboo 4.0.pdf",
        downloadName: "Pitchdeck_Bamboo_4.0.pdf",
        desc: "Materi Pitchdeck Bamboo 4.0 menjelaskan konsep transformasi industri bambu berbasis teknologi digital untuk restorasi lingkungan, pemberdayaan masyarakat adat, dan pembangunan ekonomi hijau berkelanjutan. Proyek ini mengintegrasikan bambu, teknologi 4.0, big data, IoT, drone, dan sistem digital untuk menciptakan ekosistem agroforestri bambu yang transparan, modern, dan bernilai ekonomi tinggi.\n\nPitchdeck ini juga menjelaskan masalah besar seperti deforestasi, krisis air, dan kemiskinan masyarakat adat, lalu menawarkan solusi melalui penanaman bambu digital di lahan adat Kasepuhan Cibarani seluas ±490 hektar, dengan target restorasi lingkungan, carbon credit, industri bambu terintegrasi, dan pemberdayaan petani milenial.\n\nSelain itu, materi ini memaparkan peluang pasar ekonomi hijau global, roadmap proyek 4 tahun, tim ahli, model bisnis sirkular, kebutuhan investasi Rp 8,84 miliar, hingga visi besar membangun peradaban Nusantara yang hijau, mandiri, dan berkelanjutan melalui bambu.\n\nKonsep Bamboo 4.0 sendiri sejalan dengan perkembangan Agriculture 4.0 and smart farming yang memanfaatkan IoT, big data, drone, dan teknologi digital untuk meningkatkan efisiensi, keberlanjutan, serta transparansi rantai pasok pertanian modern.",
        userId: adminUid,
        author: adminName,
        username: adminUsername,
        likes: [],
        sharesCount: 0,
        comments: [],
        gifts: [],
        timestamp: new Date().getTime() - 2000
      }
    ];

    for (const mat of defaultMaterials) {
      try {
        await addDoc(collection(db, "premium_materials"), mat);
      } catch (err) {
        console.error("Error inserting default premium material:", err);
      }
    }
  };

  const handleUploadPdfChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("⚠️ Ukuran file PDF maksimal adalah 10MB!");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setNewMatForm(prev => ({
        ...prev,
        pdf: event.target.result,
        downloadName: file.name
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleUploadCoverChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const compressed = await compressImage(event.target.result, 400, 300, 0.7);
      setNewMatForm(prev => ({
        ...prev,
        cover: compressed
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleEditPdfChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("⚠️ Ukuran file PDF maksimal adalah 10MB!");
      return;
    }
    const reader = new FileReader();
    reader.onload = (event) => {
      setEditMatForm(prev => ({
        ...prev,
        pdf: event.target.result,
        downloadName: file.name
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleEditCoverChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const compressed = await compressImage(event.target.result, 400, 300, 0.7);
      setEditMatForm(prev => ({
        ...prev,
        cover: compressed
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleUploadMatSubmit = async (e) => {
    e.preventDefault();
    console.log("🚀 handleUploadMatSubmit triggered!");
    if (!user || !isKycVerifiedOrAdmin) {
      alert("⚠️ Hanya kontributor terverifikasi KYC atau Admin yang dapat mengunggah materi!");
      return;
    }
    if (!newMatForm.title || !newMatForm.desc || !newMatForm.pdf || !newMatForm.cover) {
      alert("⚠️ Harap lengkapi semua field, termasuk Cover dan PDF!");
      return;
    }

    const isDuplicate = premiumMaterials.some(m => m.title.toLowerCase().trim() === newMatForm.title.toLowerCase().trim());
    if (isDuplicate) {
      alert("⚠️ Artikel dengan judul ini sudah ada di Perpustakaan Premium. Unggah ditolak.");
      return;
    }

    const finalTag = newMatForm.tag === 'Lainnya' ? (customTagNew.trim() || 'Lainnya') : newMatForm.tag;

    setIsUploading(true);
    try {
      console.log("⏳ Uploading to Firebase Storage...");
      const timestamp = new Date().getTime();
      let coverUrl = newMatForm.cover;
      let pdfUrl = newMatForm.pdf;

      const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
      const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
      
      if (!cloudName || !uploadPreset) throw new Error("Cloudinary configuration is missing. Harap cek Vercel.");

      const uploadToCloudinary = async (dataUrl) => {
        const formData = new FormData();
        formData.append('file', dataUrl);
        formData.append('upload_preset', uploadPreset);
        const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
          method: 'POST',
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "Gagal mengunggah ke Cloudinary");
        return data.secure_url;
      };

      if (newMatForm.cover.startsWith('data:image')) {
         coverUrl = await uploadToCloudinary(newMatForm.cover);
      }
      
      if (newMatForm.pdf.startsWith('data:application/pdf')) {
         pdfUrl = await uploadToCloudinary(newMatForm.pdf);
      }

      console.log("⏳ Saving metadata to Firestore...");
      const newMat = {
        title: newMatForm.title,
        tag: finalTag,
        desc: newMatForm.desc,
        cover: coverUrl,
        pdf: pdfUrl,
        downloadName: newMatForm.downloadName,
        userId: user.id,
        author: user.name || user.username || "Anonim",
        username: user.username || "user",
        likes: [],
        sharesCount: 0,
        comments: [],
        gifts: [],
        timestamp: timestamp
      };

      const docRef = await addDoc(collection(db, "premium_materials"), newMat);
      console.log("✅ Metadata saved. Document ID:", docRef.id);
      import('../../services/bamboonomic/bamboonomicService').then(({ submitBamboonomicEvent }) =>
        submitBamboonomicEvent({
          activityType: 'ACT07',
          sourceModule: 'Academy',
          sourceRecordId: docRef.id,
          eventPayload: { title: newMatForm.title }
        })
      ).catch(() => {});

      // RAG: Sync to Knowledge Base for BambuBot
      try {
        await createKnowledgeItem({
          form: {
            title: newMatForm.title,
            summary: newMatForm.desc,
            extractedText: newMatForm.desc,
            tags: finalTag,
            type: 'Artikel',
            author: user.name || user.username || "Anonim",
            sourceUrl: window.location.href,
          },
          file: null,
          user: user
        });
        console.log("✅ Synced to Knowledge Library");
      } catch (err) {
        console.warn("⚠️ Failed to sync to Knowledge Library:", err);
      }

      alert("✅ Berhasil mengunggah materi riset premium!");
      setNewMatForm({
        title: '',
        tag: 'Pustaka Relawan Hijau',
        desc: '',
        cover: '',
        pdf: '',
        downloadName: ''
      });
      setCustomTagNew('');
      setIsUploadMatModalOpen(false);
    } catch (err) {
      console.error("❌ Error uploading material:", err);
      alert("❌ Gagal mengunggah materi: " + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleUploadCourseSubmit = async (e) => {
    e.preventDefault();
    if (!user || !isKycVerifiedOrAdmin) {
      alert("⚠️ Hanya kontributor terverifikasi KYC atau Admin yang dapat mengunggah modul!");
      return;
    }
    if (!newDynamicCourseForm.title || !newDynamicCourseForm.tutor || !newDynamicCourseForm.cover || !newDynamicCourseForm.pdf) {
      alert("⚠️ Harap lengkapi semua field, termasuk Image Cover dan PDF Modul!");
      return;
    }

    setIsUploading(true);
    try {
      const timestamp = new Date().getTime();
      let coverUrl = newDynamicCourseForm.cover;
      let pdfUrl = newDynamicCourseForm.pdf;

      const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
      const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
      
      if (!cloudName || !uploadPreset) throw new Error("Cloudinary configuration is missing.");

      const uploadToCloudinary = async (dataUrl) => {
        const formData = new FormData();
        formData.append('file', dataUrl);
        formData.append('upload_preset', uploadPreset);
        const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
          method: 'POST',
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "Gagal mengunggah ke Cloudinary");
        return data.secure_url;
      };

      if (newDynamicCourseForm.cover.startsWith('data:image')) {
         coverUrl = await uploadToCloudinary(newDynamicCourseForm.cover);
      }
      if (newDynamicCourseForm.pdf.startsWith('data:application/pdf')) {
         pdfUrl = await uploadToCloudinary(newDynamicCourseForm.pdf);
      }

      const newCourse = {
        title: newDynamicCourseForm.title,
        category: "Modul Komunitas",
        duration: "Bervariasi",
        modules: 1,
        students: 0,
        img: coverUrl,
        pdf: pdfUrl,
        tutor: newDynamicCourseForm.tutor,
        uploaderId: user.id,
        uploaderName: user.name || user.username || "Anonim",
        timestamp: timestamp,
        enrolledUsers: []
      };

      await addDoc(collection(db, "academy_courses"), newCourse);
      
      alert("✅ Berhasil mengunggah modul kursus!");
      setNewDynamicCourseForm({ title: '', tutor: '', cover: '', pdf: '' });
      setIsUploadCourseModalOpen(false);
    } catch (err) {
      console.error("❌ Error uploading course:", err);
      alert("❌ Gagal mengunggah modul: " + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleEditCourseSubmit = async (e) => {
    e.preventDefault();
    if (!editDynamicCourseForm.id) return;
    setIsUploading(true);
    try {
      const courseRef = doc(db, "academy_courses", editDynamicCourseForm.id);
      let coverUrl = editDynamicCourseForm.cover;
      let pdfUrl = editDynamicCourseForm.pdf;
      
      const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
      const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
      
      if (!cloudName || !uploadPreset) throw new Error("Cloudinary configuration is missing.");

      const uploadToCloudinary = async (dataUrl) => {
        const formData = new FormData();
        formData.append('file', dataUrl);
        formData.append('upload_preset', uploadPreset);
        const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
          method: 'POST',
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "Gagal mengunggah ke Cloudinary");
        return data.secure_url;
      };

      if (editDynamicCourseForm.cover.startsWith('data:image')) {
         coverUrl = await uploadToCloudinary(editDynamicCourseForm.cover);
      }
      if (editDynamicCourseForm.pdf.startsWith('data:application/pdf')) {
         pdfUrl = await uploadToCloudinary(editDynamicCourseForm.pdf);
      }

      await updateDoc(courseRef, {
        title: editDynamicCourseForm.title,
        tutor: editDynamicCourseForm.tutor,
        usernameChat: editDynamicCourseForm.usernameChat,
        img: coverUrl,
        pdf: pdfUrl,
      });

      alert("✅ Berhasil memperbarui modul kursus!");
      setIsEditCourseModalOpen(false);
    } catch (err) {
      console.error("❌ Error updating course:", err);
      alert("❌ Gagal memperbarui modul: " + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteCourse = async (courseId) => {
    if (window.confirm("Apakah Anda yakin ingin menghapus modul ini? Semua data terkait (termasuk peserta) akan hilang permanen.")) {
      try {
        await deleteDoc(doc(db, "academy_courses", courseId));
        alert("✅ Modul berhasil dihapus!");
      } catch (err) {
        console.error("Gagal menghapus modul:", err);
        alert("❌ Terjadi kesalahan saat menghapus modul.");
      }
    }
  };

  const handleEditMatSubmit = async (e) => {
    e.preventDefault();
    console.log("🚀 handleEditMatSubmit triggered!");
    if (!editMatForm.id) return;
    const finalTag = editMatForm.tag === 'Lainnya' ? (customTagEdit.trim() || 'Lainnya') : editMatForm.tag;
    setIsUploading(true);
    try {
      console.log("⏳ Updating document in Firestore...");
      const matRef = doc(db, "premium_materials", editMatForm.id);
      
      let coverUrl = editMatForm.cover;
      let pdfUrl = editMatForm.pdf;
      const timestamp = new Date().getTime();
      const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
      const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;
      
      if (!cloudName || !uploadPreset) throw new Error("Cloudinary configuration is missing.");

      const uploadToCloudinary = async (dataUrl) => {
        const formData = new FormData();
        formData.append('file', dataUrl);
        formData.append('upload_preset', uploadPreset);
        const res = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`, {
          method: 'POST',
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error?.message || "Gagal mengunggah ke Cloudinary");
        return data.secure_url;
      };

      if (editMatForm.cover && editMatForm.cover.startsWith('data:image')) {
         coverUrl = await uploadToCloudinary(editMatForm.cover);
      }
      
      if (editMatForm.pdf && editMatForm.pdf.startsWith('data:application/pdf')) {
         pdfUrl = await uploadToCloudinary(editMatForm.pdf);
      }

      console.log("⏳ Updating metadata to Firestore...");

      // Update metadata fields
      await updateDoc(matRef, {
        title: editMatForm.title,
        tag: finalTag,
        desc: editMatForm.desc,
        cover: coverUrl,
        pdf: pdfUrl,
        downloadName: editMatForm.downloadName
      });

      console.log("✅ Firestore document updated successfully!");
      alert("✅ Berhasil memperbarui materi riset premium!");
      setCustomTagEdit('');
      setIsEditMatModalOpen(false);
    } catch (err) {
      console.error("❌ Error editing material:", err);
      alert("❌ Gagal memperbarui materi: " + err.message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleEditMatClick = (mat) => {
    const defaults = ["Pustaka Relawan Hijau", "Panduan Strategis Bisnis", "Transformasi Digital & Investasi", "Sains Konstruksi", "Kebijakan & Karbon"];
    const isCustom = !defaults.includes(mat.tag);
    setEditMatForm({
      id: mat.id,
      title: mat.title || '',
      tag: isCustom ? 'Lainnya' : (mat.tag || 'Pustaka Relawan Hijau'),
      desc: mat.desc || '',
      cover: mat.cover || '',
      pdf: mat.pdf || '',
      downloadName: mat.downloadName || ''
    });
    if (isCustom) {
      setCustomTagEdit(mat.tag || '');
    } else {
      setCustomTagEdit('');
    }
    setIsEditMatModalOpen(true);
  };

  const handleLikeMat = async (mat) => {
    if (!user) {
      alert("⚠️ Harap login terlebih dahulu untuk memberikan Suka!");
      return;
    }
    const matRef = doc(db, "premium_materials", mat.id);
    const hasLiked = mat.likes?.includes(user.id);
    try {
      await updateDoc(matRef, {
        likes: hasLiked ? arrayRemove(user.id) : arrayUnion(user.id)
      });
    } catch (err) {
      console.error("Error liking material:", err);
    }
  };

  const handleShareMat = async (mat) => {
    setShareModalData({
      isOpen: true,
      url: `${getPublicProductionOrigin()}/#/bamboochain/academy?ebook=${mat.id}`,
      title: `Unduh & baca riset premium "${mat.title}" di BaMbooChain Academy!`
    });
    const matRef = doc(db, "premium_materials", mat.id);
    try {
      await updateDoc(matRef, {
        sharesCount: increment(1)
      });
    } catch (err) {
      console.error(err);
    }
  };

  const handleAddCommentMat = async (e, matId) => {
    e.preventDefault();
    if (!user) {
      alert("⚠️ Harap login terlebih dahulu untuk berkomentar!");
      return;
    }
    const text = commentInputs[matId]?.trim();
    if (!text) return;

    const newComment = {
      id: 'comment_' + Date.now(),
      userId: user.id,
      username: user.username || user.name || "Anonim",
      text,
      timestamp: Date.now()
    };

    const matRef = doc(db, "premium_materials", matId);
    try {
      await updateDoc(matRef, {
        comments: arrayUnion(newComment)
      });
      setCommentInputs(prev => ({ ...prev, [matId]: '' }));
    } catch (err) {
      console.error("Error adding comment:", err);
    }
  };

  const handleSendGiftMat = async (mat) => {
    if (!user) {
      alert("⚠️ Harap login untuk mengirimkan Gift!");
      return;
    }
    const amt = parseFloat(giftAmounts[mat.id] || '1');
    if (isNaN(amt) || amt <= 0) {
      alert("⚠️ Harap masukkan jumlah BMC yang valid.");
      return;
    }
    if (user.id === mat.userId) {
      alert("⚠️ Anda tidak bisa mengirimkan Gift ke diri sendiri!");
      return;
    }

    setGiftingMatIds(prev => ({ ...prev, [mat.id]: true }));
    const success = await giftBmc(
      mat.userId,
      mat.username,
      amt,
      `Tipping Riset Premium: ${mat.title}`
    );
    setGiftingMatIds(prev => ({ ...prev, [mat.id]: false }));

    if (success) {
      const giftItem = {
        id: 'gift_' + Date.now(),
        senderId: user.id,
        senderUsername: user.username,
        amount: amt,
        timestamp: Date.now()
      };
      const matRef = doc(db, "premium_materials", mat.id);
      await updateDoc(matRef, {
        gifts: arrayUnion(giftItem)
      });
      setGiftAmounts(prev => ({ ...prev, [mat.id]: '' }));
      setGiftMatId(null);
    }
  };

  const [selectedArticle, setSelectedArticle] = useState(null);

  // Responsive mobile detector
  const [windowWidth, setWindowWidth] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isMobile = windowWidth <= 768;

  // Auto-open article modal from URL query param (?article=...)
  useEffect(() => {
    const getArticleParam = () => {
      const searchParams = new URLSearchParams(window.location.search);
      if (searchParams.get('article')) return searchParams.get('article');
      if (window.location.hash && window.location.hash.includes('?')) {
        const hashQuery = window.location.hash.split('?')[1];
        const hashParams = new URLSearchParams(hashQuery);
        return hashParams.get('article');
      }
      return null;
    };

    const targetArticleId = getArticleParam();
    if (targetArticleId && allArticles.length > 0) {
      const found = allArticles.find(a => String(a.id) === String(targetArticleId));
      if (found) {
        setSelectedArticle(found);
      }
    }
  }, [allArticles]);
  const [shareModalData, setShareModalData] = useState({ isOpen: false, url: '', title: '' });
  const [isEditingArticle, setIsEditingArticle] = useState(false);
  const [editArticleForm, setEditArticleForm] = useState({
    title: '',
    excerpt: '',
    content: '',
    category: 'Sains Bambu',
    otherCategory: '',
    readTime: '5 Menit Baca',
    image: '',
    images: []
  });
  const [newCommentText, setNewCommentText] = useState("");
  const [shareAlert, setShareAlert] = useState(null);
  
  // New States for Gifts & Writer Submissions
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(null);
  const [giftAmount, setGiftAmount] = useState("10");
  const [giftStatus, setGiftStatus] = useState("idle");
  const [adminRecipient, setAdminRecipient] = useState(null);

  // Resolve Admin Recipient once on mount
  useEffect(() => {
    const fetchAdmin = async () => {
      try {
        const usersRef = collection(db, "users");
        const q1 = query(usersRef, where("username", "==", "albantani"));
        const snap1 = await getDocs(q1);
        if (!snap1.empty) {
          setAdminRecipient({
            uid: snap1.docs[0].id,
            name: snap1.docs[0].data().name || "albantani",
            username: "albantani"
          });
          return;
        }
        const q2 = query(usersRef, where("username", "==", "admin_yayasan"));
        const snap2 = await getDocs(q2);
        if (!snap2.empty) {
          setAdminRecipient({
            uid: snap2.docs[0].id,
            name: snap2.docs[0].data().name || "Yayasan",
            username: "admin_yayasan"
          });
          return;
        }
        // Fallback
        setAdminRecipient({
          uid: "admin_default_id",
          name: "Yayasan",
          username: "admin_yayasan"
        });
      } catch (err) {
        console.error("Error fetching admin for AcademyPage:", err);
      }
    };
    fetchAdmin();
  }, []);

  const [isWriterModalOpen, setIsWriterModalOpen] = useState(false);
  const [newArticleForm, setNewArticleForm] = useState({
    title: '',
    excerpt: '',
    content: '',
    category: 'Sains Bambu',
    otherCategory: '', // For custom category input when 'Lainnya' is selected
    readTime: '5 Menit Baca',
    image: '', // Base64 uploaded image URL
    images: [] // Array of Base64 uploaded image URLs
  });

  const articleImageContainerRef = useRef(null);
  const [currentArticleImgIdx, setCurrentArticleImgIdx] = useState(0);

  // Reset scroll and index when selectedArticle changes
  useEffect(() => {
    if (selectedArticle) {
      setCurrentArticleImgIdx(0);
      if (articleImageContainerRef.current) {
        articleImageContainerRef.current.scrollLeft = 0;
      }
    }
  }, [selectedArticle]);

  const handleArticleImageScroll = (e) => {
    const container = e.currentTarget;
    const scrollLeft = container.scrollLeft;
    const width = container.clientWidth;
    if (width > 0) {
      const idx = Math.round(scrollLeft / width);
      if (idx !== currentArticleImgIdx) {
        setCurrentArticleImgIdx(idx);
      }
    }
  };

  const scrollToArticleImage = (idx) => {
    setCurrentArticleImgIdx(idx);
    if (articleImageContainerRef.current) {
      const container = articleImageContainerRef.current;
      container.scrollTo({ left: container.clientWidth * idx, behavior: 'smooth' });
    }
  };

  const handlePrevArticleImg = () => {
    const total = selectedArticle?.images?.length || 0;
    if (total <= 1) return;
    const newIdx = (currentArticleImgIdx - 1 + total) % total;
    scrollToArticleImage(newIdx);
  };

  const handleNextArticleImg = () => {
    const total = selectedArticle?.images?.length || 0;
    if (total <= 1) return;
    const newIdx = (currentArticleImgIdx + 1) % total;
    scrollToArticleImage(newIdx);
  };

  const getArticleLikesCount = (art) => {
    if (!art) return 0;
    if (typeof art.id === 'string' && art.id.startsWith('art_')) {
      return art.likes?.length || 0;
    }
    return interactions[art.id]?.likes || 0;
  };

  const isArticleLiked = (art) => {
    if (!art || !user) return false;
    if (typeof art.id === 'string' && art.id.startsWith('art_')) {
      return !!art.likes?.includes(user.id);
    }
    return !!interactions[art.id]?.liked;
  };

  const getArticleComments = (art) => {
    if (!art) return [];
    if (typeof art.id === 'string' && art.id.startsWith('art_')) {
      return art.comments || [];
    }
    return interactions[art.id]?.comments || [];
  };

  const getArticleSharesCount = (art) => {
    if (!art) return 0;
    if (typeof art.id === 'string' && art.id.startsWith('art_')) {
      return art.sharesCount || 0;
    }
    return interactions[art.id]?.shares || 0;
  };

  const [interactions, setInteractions] = useState({
    1: { likes: 42, liked: false, shares: 12, comments: [
      { user: "Budi Santoso", text: "Ulasan yang sangat mendalam! Ternyata kerapatan kapiler bambu berpengaruh besar pada kekuatan tarik.", date: "15 Mei 2026" },
      { user: "Siti Rahma", text: "Terima kasih Prof Hariadi atas ilmunya. Sangat bermanfaat untuk proyek villa bambu saya.", date: "16 Mei 2026" }
    ]},
    2: { likes: 58, liked: false, shares: 19, comments: [
      { user: "Kang Cecep", text: "Metode Kemiri ini terbukti Abah, di kampung saya bambu yang direndam lumpur awet puluhan tahun.", date: "12 Mei 2026" }
    ]},
    3: { likes: 95, liked: false, shares: 34, comments: [
      { user: "Dr. Adrian", text: "Sangat menarik data kuantifikasi karbon apus. Bisa menjadi dasar pengajuan kredit karbon adat.", date: "10 Mei 2026" }
    ]},
    4: { likes: 73, liked: false, shares: 25, comments: [
      { user: "Ars. Rahmat", text: "Sambungan mortar pengisi ini memecahkan masalah retak ujung bambu bulat. Solusi brilian!", date: "05 Mei 2026" }
    ]}
  });

  const handleLike = async (articleId, e) => {
    if (e) e.stopPropagation();
    if (!user) {
      alert("⚠️ Harap login terlebih dahulu untuk memberikan Suka!");
      if (setAuthModalInitialTab) setAuthModalInitialTab('login');
      if (setIsAuthModalOpen) setIsAuthModalOpen(true);
      return;
    }

    const isDb = typeof articleId === 'string' && articleId.startsWith('art_');

    if (isDb) {
      try {
        const articleRef = doc(db, "articles", articleId);
        const art = (articles || []).find(a => a.id === articleId);
        if (!art) return;
        const hasLiked = art.likes?.includes(user.id);
        await updateDoc(articleRef, {
          likes: hasLiked ? arrayRemove(user.id) : arrayUnion(user.id)
        });
      } catch (err) {
        console.error("Error liking article in AcademyPage:", err);
      }
    } else {
      setInteractions(prev => {
        const current = prev[articleId] || { likes: 0, liked: false, shares: 0, comments: [] };
        return {
          ...prev,
          [articleId]: {
            ...current,
            liked: !current.liked,
            likes: current.liked ? current.likes - 1 : current.likes + 1
          }
        };
      });
    }
  };

  const handleShare = async (articleId, title, e) => {
    if (e) e.stopPropagation();
    const shareUrl = `${getPublicProductionOrigin()}/article/${articleId}`;
    setShareModalData({
      isOpen: true,
      url: shareUrl,
      title: `Baca artikel menarik "${title}" di BaMbooChain Academy!`
    });

    const isDb = typeof articleId === 'string' && articleId.startsWith('art_');

    if (isDb) {
      try {
        const articleRef = doc(db, "articles", articleId);
        await updateDoc(articleRef, {
          sharesCount: increment(1)
        });
      } catch (err) {
        console.error("Error incrementing share count in AcademyPage:", err);
      }
    } else {
      setInteractions(prev => {
        const current = prev[articleId] || { likes: 0, liked: false, shares: 0, comments: [] };
        return {
          ...prev,
          [articleId]: {
            ...current,
            shares: current.shares + 1
          }
        };
      });
    }
  };

  const handleAddComment = async (articleId) => {
    if (!user) {
      alert("⚠️ Harap login terlebih dahulu untuk berkomentar!");
      if (setAuthModalInitialTab) setAuthModalInitialTab('login');
      if (setIsAuthModalOpen) setIsAuthModalOpen(true);
      return;
    }
    if (!newCommentText.trim()) return;

    const isDb = typeof articleId === 'string' && articleId.startsWith('art_');
    const authorName = user?.displayName || user?.username || user?.email?.split('@')[0] || "Pegiat Bambu Hijau";

    if (isDb) {
      const newComment = {
        id: 'comment_' + Date.now(),
        userId: user.id,
        username: user.username || authorName,
        user: authorName,
        text: newCommentText.trim(),
        date: new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
        timestamp: Date.now()
      };
      try {
        const articleRef = doc(db, "articles", articleId);
        await updateDoc(articleRef, {
          comments: arrayUnion(newComment)
        });
        setNewCommentText("");
      } catch (err) {
        console.error("Error adding comment in AcademyPage:", err);
      }
    } else {
      setInteractions(prev => {
        const current = prev[articleId] || { likes: 0, liked: false, shares: 0, comments: [] };
        return {
          ...prev,
          [articleId]: {
            ...current,
            comments: [
              ...current.comments,
              {
                user: authorName,
                text: newCommentText.trim(),
                date: "Baru saja"
              }
            ]
          }
        };
      });
      setNewCommentText("");
    }
  };

  const handleSendGift = async () => {
    if (!user) {
      alert("⚠️ Harap login terlebih dahulu untuk mengirimkan Gift!");
      if (setAuthModalInitialTab) setAuthModalInitialTab('login');
      if (setIsAuthModalOpen) setIsAuthModalOpen(true);
      return;
    }

    const amt = parseFloat(giftAmount);
    if (isNaN(amt) || amt <= 0) {
      alert("⚠️ Harap masukkan jumlah BMC yang valid.");
      return;
    }

    const targetArticle = allArticles.find(art => String(art.id) === String(isGiftModalOpen));
    if (!targetArticle) {
      alert("⚠️ Artikel tidak ditemukan!");
      return;
    }

    const isDb = typeof targetArticle.id === 'string' && targetArticle.id.startsWith('art_');
    const recipientId = isDb ? targetArticle.userId : adminRecipient?.uid;
    const recipientUsername = isDb ? targetArticle.username : adminRecipient?.username;

    if (!recipientId || !recipientUsername) {
      alert("⚠️ Penerima tidak ditemukan, silakan coba lagi.");
      return;
    }

    if (user.id === recipientId) {
      alert("⚠️ Anda tidak bisa mengirimkan Gift ke diri sendiri!");
      return;
    }

    setGiftStatus('processing');
    try {
      const success = await giftBmc(
        recipientId,
        recipientUsername,
        amt,
        `Tipping Artikel: ${targetArticle.title}`
      );

      if (success) {
        setGiftStatus('success');

        if (isDb) {
          const giftItem = {
            id: 'gift_' + Date.now(),
            senderId: user.id,
            senderUsername: user.username || user.displayName || "Pegiat Bambu Hijau",
            amount: amt,
            timestamp: Date.now()
          };
          const articleRef = doc(db, "articles", targetArticle.id);
          await updateDoc(articleRef, {
            gifts: arrayUnion(giftItem)
          });
        } else {
          setInteractions(prev => {
            const current = prev[targetArticle.id] || { likes: 0, liked: false, shares: 0, comments: [] };
            const currentGifts = current.gifts || [];
            return {
              ...prev,
              [targetArticle.id]: {
                ...current,
                gifts: [
                  ...currentGifts,
                  {
                    id: 'gift_' + Date.now(),
                    senderId: user.id,
                    senderUsername: user.username,
                    amount: amt,
                    timestamp: Date.now()
                  }
                ]
              }
            };
          });
        }

        setTimeout(() => {
          setIsGiftModalOpen(null);
          setGiftStatus('idle');
          setGiftAmount("10");
        }, 2000);
      } else {
        setGiftStatus('idle');
      }
    } catch (err) {
      console.error("Error tipping article:", err);
      alert("❌ Terjadi kesalahan saat mengirimkan gift.");
      setGiftStatus('idle');
    }
  };

  const handleNewArticleSubmit = async () => {
    if (!newArticleForm.title || !newArticleForm.excerpt || !newArticleForm.content) {
      alert("⚠️ Harap lengkapi semua field sebelum mengirim!");
      return;
    }
    
    if (newArticleForm.category === 'Lainnya' && !newArticleForm.otherCategory.trim()) {
      alert("⚠️ Harap tentukan kategori lainnya!");
      return;
    }
    
    const finalCategory = newArticleForm.category === 'Lainnya' ? newArticleForm.otherCategory.trim() : newArticleForm.category;
    
    const articleId = 'art_' + Date.now();
    
    // Initialize interaction state dynamically
    setInteractions(prev => ({
      ...prev,
      [articleId]: {
        likes: 0,
        liked: false,
        shares: 0,
        comments: []
      }
    }));

    const articleData = {
      title: newArticleForm.title,
      excerpt: newArticleForm.excerpt,
      content: newArticleForm.content,
      category: finalCategory,
      readTime: newArticleForm.readTime,
      image: newArticleForm.image || '',
      images: newArticleForm.images || [],
      author: user?.displayName || user?.email?.split('@')[0] || "Pegiat Bambu Hijau",
      role: "Kontributor Pegiat Bambu",
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${articleId}`
    };

    const success = await submitArticle(articleData);
    if (success) {
      setIsWriterModalOpen(false);
      setNewArticleForm({ title: '', excerpt: '', content: '', category: 'Sains Bambu', otherCategory: '', readTime: '5 Menit Baca', image: '', images: [] });
    }
  };

  const startEditingArticle = () => {
    if (!selectedArticle) return;
    const defaultCategories = ["Sains Bambu", "Arsitektur Hijau", "Ekologi Karbon", "Kearifan Lokal", "Budidaya Bambu"];
    const isOther = !defaultCategories.includes(selectedArticle.category);
    
    setEditArticleForm({
      title: selectedArticle.title || '',
      excerpt: selectedArticle.excerpt || '',
      content: selectedArticle.content || '',
      category: isOther ? 'Lainnya' : (selectedArticle.category || 'Sains Bambu'),
      otherCategory: isOther ? (selectedArticle.category || '') : '',
      readTime: selectedArticle.readTime || '5 Menit Baca',
      image: selectedArticle.image || '',
      images: selectedArticle.images || []
    });
    setIsEditingArticle(true);
  };

  const handleEditArticleSubmit = async () => {
    if (!editArticleForm.title || !editArticleForm.excerpt || !editArticleForm.content) {
      alert("⚠️ Harap lengkapi semua field sebelum menyimpan!");
      return;
    }
    
    if (editArticleForm.category === 'Lainnya' && !editArticleForm.otherCategory.trim()) {
      alert("⚠️ Harap tentukan kategori lainnya!");
      return;
    }
    
    const finalCategory = editArticleForm.category === 'Lainnya' ? editArticleForm.otherCategory.trim() : editArticleForm.category;
    
    const articleData = {
      ...selectedArticle,
      title: editArticleForm.title,
      excerpt: editArticleForm.excerpt,
      content: editArticleForm.content,
      category: finalCategory,
      readTime: editArticleForm.readTime,
      image: editArticleForm.image || '',
      images: editArticleForm.images || []
    };

    const success = await updateArticle(selectedArticle.id, articleData);
    if (success) {
      setIsEditingArticle(false);
      setSelectedArticle(articleData);
    }
  };

  // Mock Data untuk Kursus
  const courses = [
    { 
      id: 1, 
      title: "Masterclass: Budidaya Bambu Tepat Guna", 
      category: "Pertanian", 
      modules: 12, 
      duration: "4.5 Jam", 
      students: 1250, 
      img: getAssetUrl('gambar/bdb.jpg')
    },
    { 
      id: 2, 
      title: "Sertifikasi Konstruksi Bambu Modular (BamBu 5.0)", 
      category: "Arsitektur", 
      modules: 8, 
      duration: "6 Jam", 
      students: 840, 
      img: getAssetUrl('gambar/mbb.jpeg')
    },
    { 
      id: 3, 
      title: "Blockchain Bamboo: Tokenomics & Ekologi Web3", 
      category: "Teknologi", 
      modules: 15, 
      duration: "8 Jam", 
      students: 2100, 
      img: getAssetUrl('gambar/bmc.jpg')
    }
  ];

  return (
    <div style={{ paddingTop: 'var(--navbar-height)', paddingBottom: '80px', minHeight: '100vh', background: 'var(--bg-color)' }}>
      
      {/* HEADER SECTION */}
      <div className="container" style={{ textAlign: 'center', marginBottom: '60px' }}>
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
          <div style={{ background: 'rgba(245, 159, 0, 0.1)', padding: '16px', borderRadius: '50%', color: '#f59f00' }}>
            <GraduationCap size={40} />
          </div>
        </div>
         <h1 style={{ fontSize: '3rem', fontWeight: '900', color: 'var(--text-main)', marginBottom: '16px', letterSpacing: '-0.5px' }}>
          {t('academy_title')}
        </h1>
        <p style={{ fontSize: '1.2rem', color: 'var(--text-muted)', maxWidth: '600px', margin: '0 auto', marginBottom: '30px' }}>
          {t('academy_subtitle')}
        </p>

        {/* SEARCH BAR */}
        <div style={{ maxWidth: '600px', margin: '0 auto', position: 'relative' }}>
          <input 
            type="text" 
            placeholder={t('academy_search_ph')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              padding: '16px 24px',
              paddingLeft: '48px',
              borderRadius: '30px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-card)',
              color: 'var(--text-main)',
              fontSize: '1rem',
              boxShadow: '0 4px 15px rgba(0,0,0,0.05)',
              outline: 'none'
            }}
          />
          <Search size={20} color="var(--text-muted)" style={{ position: 'absolute', left: '18px', top: '50%', transform: 'translateY(-50%)' }} />
        </div>

        {/* TOGGLE GLOBAL MODE */}
        <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px' }}>
          <span style={{ fontSize: '0.95rem', color: isGlobalMode ? 'var(--text-muted)' : 'var(--primary)', fontWeight: 'bold' }}>{t('academy_tab_internal')}</span>
          <label className="switch" style={{ position: 'relative', display: 'inline-block', width: '54px', height: '28px' }}>
            <input type="checkbox" checked={isGlobalMode} onChange={(e) => setIsGlobalMode(e.target.checked)} style={{ opacity: 0, width: 0, height: 0 }} />
            <span className="slider round" style={{ position: 'absolute', cursor: 'pointer', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: isGlobalMode ? 'var(--primary)' : '#cbd5e1', transition: '.4s', borderRadius: '34px' }}>
               <span style={{ position: 'absolute', height: '20px', width: '20px', left: isGlobalMode ? '30px' : '4px', bottom: '4px', backgroundColor: 'white', transition: '.4s', borderRadius: '50%' }}></span>
            </span>
          </label>
          <span style={{ fontSize: '0.95rem', color: isGlobalMode ? 'var(--primary)' : 'var(--text-muted)', fontWeight: 'bold' }}>{t('academy_tab_global')}</span>
        </div>
      </div>

      <div className="container" style={{ display: 'flex', flexDirection: 'column', gap: '50px' }}>
        
        {/* GLOBAL SEARCH RESULTS */}
        {isGlobalMode && (
          <div style={{ background: 'var(--bg-card)', borderRadius: '24px', padding: '30px', border: '1px solid var(--border-color)' }}>
            <h2 style={{ fontSize: '1.8rem', color: 'var(--text-main)', marginBottom: '20px', display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Search size={24} color="var(--primary)" /> Hasil Pencarian Jurnal Global
            </h2>
            {isSearchingGlobal ? (
               <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Mencari di database OpenAlex (250+ Juta Jurnal)...</div>
            ) : globalResults.length === 0 ? (
               <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Ketik minimal 3 karakter untuk mencari jurnal internasional.</div>
            ) : (
               <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                 {globalResults.map(res => (
                   <div key={res.id} style={{ padding: '24px', border: '1px solid var(--border-color)', borderRadius: '16px', background: 'var(--bg-color)', transition: 'transform 0.2s' }} onMouseEnter={(e) => e.currentTarget.style.transform = 'translateY(-2px)'} onMouseLeave={(e) => e.currentTarget.style.transform = 'translateY(0)'}>
                     <h3 style={{ fontSize: '1.25rem', marginBottom: '8px', color: 'var(--text-main)', lineHeight: 1.4 }}>{res.title}</h3>
                     <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', marginBottom: '16px' }}>
                       Oleh: <strong>{res.authorships?.map(a => a.author.display_name).join(', ')}</strong> | Tahun: <strong>{res.publication_year}</strong> | Penerbit: <strong>{res.primary_location?.source?.display_name || 'N/A'}</strong>
                     </p>
                     <div style={{ display: 'flex', gap: '12px' }}>
                       {res.open_access?.is_oa && res.open_access.oa_url ? (
                         <a href={res.open_access.oa_url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 20px', background: 'var(--primary)', color: 'white', borderRadius: '12px', textDecoration: 'none', fontWeight: 'bold', fontSize: '0.9rem' }}>
                           <DownloadCloud size={16} /> Unduh PDF (Open Access)
                         </a>
                       ) : (
                         <a href={res.doi} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 20px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '12px', textDecoration: 'none', fontWeight: 'bold', fontSize: '0.9rem' }}>
                           <FileText size={16} /> Lihat di Jurnal (DOI)
                         </a>
                       )}
                     </div>
                   </div>
                 ))}
               </div>
            )}
          </div>
        )}

        {!isGlobalMode && (
          <>
        {/* COURSES SECTION */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '32px' }}>
            <div>
              <h2 style={{ fontSize: '2rem', color: 'var(--text-main)', margin: '0 0 8px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                <BookOpen size={28} color="var(--primary)" /> {t('academy_catalog_title')}
              </h2>
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>{t('academy_catalog_desc')}</p>
            </div>
            {isKycVerifiedOrAdmin && (
              <button 
                onClick={() => setIsUploadCourseModalOpen(true)}
                style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 'bold', fontSize: '0.9rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 15px rgba(12,166,120,0.15)' }}
              >
                <UploadCloud size={16} /> Unggah Modul
              </button>
            )}
          </div>

          <div className="custom-scrollbar" style={{ display: 'flex', overflowX: 'auto', gap: '30px', paddingBottom: '20px', scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' }}>
            {[...dynamicCourses, ...courses].filter(c => 
              c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
              c.category.toLowerCase().includes(searchQuery.toLowerCase())
            ).map((course) => {
              const isEnrolled = user && course.enrolledUsers?.includes(user.id);
              return (
              <div key={course.id} style={{ minWidth: '320px', flexShrink: 0, scrollSnapAlign: 'start', background: 'var(--bg-card)', borderRadius: '20px', overflow: 'hidden', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', transition: 'transform 0.3s', cursor: 'pointer' }}
                   onMouseEnter={(e) => e.currentTarget.style.transform = 'translateY(-8px)'}
                   onMouseLeave={(e) => e.currentTarget.style.transform = 'translateY(0)'}>
                
                <div style={{ height: '200px', position: 'relative' }}>
                  <img src={course.img} alt={course.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  <div style={{ position: 'absolute', top: '16px', left: '16px', background: 'var(--bg-card)', color: 'var(--primary)', padding: '6px 12px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
                    {course.category}
                  </div>
                  {user && course.uploaderId === user.id && (
                    <div style={{ position: 'absolute', top: '16px', right: '16px', display: 'flex', gap: '8px' }}>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditDynamicCourseForm(course);
                          setIsEditCourseModalOpen(true);
                        }}
                        style={{ background: 'var(--bg-card)', border: 'none', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', color: 'var(--text-main)' }}
                        title="Edit Modul"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCourse(course.id);
                        }}
                        style={{ background: '#fa5252', border: 'none', borderRadius: '50%', width: '32px', height: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', color: 'white' }}
                        title="Hapus Modul"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                  {/* Play Button Overlay */}
                  <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', background: 'rgba(255,255,255,0.8)', borderRadius: '50%', padding: '12px', color: 'var(--primary)', boxShadow: '0 4px 16px rgba(0,0,0,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <PlayCircle size={32} />
                  </div>
                </div>
                
                <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', flex: 1 }}>
                  <h3 style={{ fontSize: '1.25rem', color: 'var(--text-main)', margin: '0 0 16px 0', lineHeight: '1.4' }}>{course.title}</h3>
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '20px', marginTop: 'auto' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      <Clock size={16} color="var(--primary)" /> {course.duration}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      <BookOpen size={16} color="var(--primary)" /> {course.modules} Modul
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>
                      {(course.students || 0).toLocaleString()} Murid Terdaftar
                    </div>
                    {isEnrolled && course.pdf ? (
                      <a href={course.pdf} target="_blank" rel="noreferrer" style={{ background: 'var(--primary)', color: 'white', textDecoration: 'none', padding: '8px 16px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', display: 'inline-block' }}>
                        Akses Modul
                      </a>
                    ) : course.isPaid && Number(course.priceIdr ?? course.price ?? 0) > 0 ? (
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          onClick={async () => {
                            try {
                              const { checkout } = await startDirectMidtransCheckout({
                                sourceModule: 'academy',
                                productId: course.id,
                                sourceRecordId: course.id,
                                quantity: 1
                              });
                              window.location.assign(checkout.redirectUrl);
                            } catch (err) {
                              alert(err.message || 'Gagal memulai pembayaran kursus Midtrans.');
                            }
                          }}
                          style={{ background: '#059669', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '20px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          Midtrans (Rp {Number(course.priceIdr ?? course.price).toLocaleString('id-ID')})
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              const { checkout } = await startDirectIpaymuCheckout({
                                sourceModule: 'academy',
                                productId: course.id,
                                sourceRecordId: course.id,
                                quantity: 1,
                                returnPath: '/bamboochain/academy'
                              });
                              window.location.assign(checkout.redirectUrl);
                            } catch (err) {
                              alert(err.message || 'Gagal memulai pembayaran kursus iPaymu.');
                            }
                          }}
                          style={{ background: '#2563eb', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '20px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          iPaymu (Rp {Number(course.priceIdr ?? course.price).toLocaleString('id-ID')})
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              const { checkout } = await startEngineDokuCheckout({
                                sourceModule: 'academy',
                                productId: course.id,
                                sourceRecordId: course.id,
                                quantity: 1,
                                returnPath: '/academy'
                              });
                              window.location.assign(checkout.redirectUrl);
                            } catch (err) {
                              alert(err.message || 'Gagal memulai pembayaran kursus DOKU.');
                            }
                          }}
                          style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '8px 14px', borderRadius: '20px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          DOKU
                        </button>
                      </div>
                    ) : (
                      <button onClick={() => handleStartLearn(course)} style={{ background: '#e6fcf5', color: 'var(--primary)', border: 'none', padding: '8px 16px', borderRadius: '20px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer' }}>
                        Mulai Belajar
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )})}
          </div>
        </div>

        {/* CERTIFICATION SECTION */}
        <PaymentHistoryPanel sourceModule="academy" title="Riwayat Pembayaran BaMbooChain Academy" />
        <div style={{ background: 'linear-gradient(135deg, #1b5e20, var(--primary))', borderRadius: '24px', padding: '30px', color: 'white', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '30px', boxShadow: '0 15px 40px rgba(12,166,120,0.2)', position: 'relative', overflow: 'hidden' }}>
          
          {/* Abstract background shapes */}
          <div style={{ position: 'absolute', top: '-10px', right: '-10px', color: 'rgba(255,255,255,0.05)' }}>
            <Award size={250} />
          </div>

          <div style={{ flex: '1 1 400px', position: 'relative', zIndex: 1 }}>
            <div style={{ padding: '40px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              <h2 style={{ fontSize: '2rem', color: 'white', margin: 0 }}>{t('academy_cert_title')}</h2>
              <div style={{ background: 'rgba(255,255,255,0.2)', padding: '6px 12px', borderRadius: '12px', fontSize: '0.85rem', fontWeight: 'bold', display: 'inline-block', marginTop: '12px', marginBottom: '20px' }}>
                Non-Fungible Token (NFT)
              </div>
            </div>
            <p style={{ fontSize: '1.1rem', color: 'rgba(255,255,255,0.9)', marginBottom: '24px', lineHeight: '1.6' }}>
              {t('academy_cert_desc')}
            </p>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
              <button style={{ background: 'white', color: 'var(--primary)', padding: '14px 28px', borderRadius: '30px', fontWeight: 'bold', fontSize: '1rem', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 15px rgba(0,0,0,0.1)' }}>
                <Award size={20} /> Lihat Etalase Sertifikat
              </button>
              <button style={{ background: 'rgba(255,255,255,0.2)', color: 'white', border: '1px solid rgba(255,255,255,0.4)', padding: '14px 28px', borderRadius: '30px', fontWeight: 'bold', fontSize: '1rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <DownloadCloud size={20} /> Verifikasi NFT
              </button>
            </div>
          </div>

          <div style={{ flex: '1 1 300px', display: 'flex', justifyContent: 'center', position: 'relative', zIndex: 1 }}>
            {/* Visualisasi Mockup Sertifikat NFT */}
            <div style={{ background: 'rgba(255,255,255,0.1)', backdropFilter: 'blur(10px)', border: '1px solid rgba(255,255,255,0.3)', padding: '24px', borderRadius: '16px', width: '100%', maxWidth: '350px', transform: 'rotate(2deg)', boxShadow: '0 20px 50px rgba(0,0,0,0.2)' }}>
              <div style={{ textAlign: 'center', borderBottom: '1px solid rgba(255,255,255,0.2)', paddingBottom: '16px', marginBottom: '16px' }}>
                <Award size={48} color="#fcc419" style={{ margin: '0 auto 8px' }} />
                <div style={{ fontSize: '0.8rem', textTransform: 'uppercase', letterSpacing: '2px', color: 'rgba(255,255,255,0.8)' }}>Official Certification</div>
                <div style={{ fontSize: '1.2rem', fontWeight: 'bold', marginTop: '8px' }}>Sabumi Green Scholar</div>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)', marginBottom: '4px' }}>Diberikan kepada:</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 'bold', fontFamily: 'monospace' }}>0x82fA...91Cc</div>
              </div>
              <div>
                <div style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)', marginBottom: '4px' }}>Keahlian Tercetak:</div>
                <div style={{ fontSize: '0.95rem', fontWeight: 'bold' }}>Master Budidaya Bambu</div>
              </div>
              <div style={{ marginTop: '20px', pt: '12px', borderTop: '1px dashed rgba(255,255,255,0.2)', display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'rgba(255,255,255,0.5)' }}>
                <span>ID: #BMB-A491</span>
                <span>On-Chain Verified ✅</span>
              </div>
            </div>
          </div>

        </div>

        {/* PREMIUM RESOURCES SECTION */}
        <div style={{ marginTop: '80px', marginBottom: '40px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.8rem', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
              <BookOpen size={24} color="var(--primary)" /> {t('academy_premium_title')}
            </h2>
            {/* Tombol Unggah Ebook/Riset selalu ditampilkan sesuai permintaan */}
            <button 
              onClick={() => setIsUploadMatModalOpen(true)}
              style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 'bold', fontSize: '0.9rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 15px rgba(12,166,120,0.15)' }}
            >
              <UploadCloud size={16} /> Unggah Ebook/Riset
            </button>
          </div>

          <div className="custom-scrollbar" style={{ display: 'flex', flexDirection: 'row', overflowX: 'auto', gap: '40px', paddingBottom: '20px', scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch' }}>
            {premiumMaterials.filter(m =>
              m.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              m.desc?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              m.tag?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              m.author?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              m.username?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              (m.publisher && m.publisher.toLowerCase().includes(searchQuery.toLowerCase()))
            ).map((ebook, idx) => {
              const alreadyLiked = user && ebook.likes?.includes(user.id);
              const isOwner = user && user.id === ebook.userId;
              
              return (
                <div key={ebook.id || idx} style={{ 
                  background: 'var(--bg-card)', 
                  border: '1px solid var(--border-color)', 
                  borderRadius: '24px', 
                  padding: '24px', 
                  boxShadow: '0 10px 45px rgba(0,0,0,0.05)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '24px',
                  alignItems: 'stretch',
                  minWidth: '360px',
                  maxWidth: '450px',
                  flexShrink: 0,
                  scrollSnapAlign: 'start'
                }}>
                  {/* Ebook Cover Mockup */}
                  <div style={{ flexShrink: 0, position: 'relative', width: '100%', height: '240px', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 15px 35px rgba(0,0,0,0.1)', border: '1px solid var(--border-color)', background: '#ffffff' }}>
                    <img 
                      src={getAssetUrl(ebook.cover)} 
                      alt={ebook.title} 
                      onError={(e) => {
                        e.target.onerror = null;
                        e.target.src = getAssetUrl('logos/bmc.png');
                      }}
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                    />
                    <div style={{ position: 'absolute', top: '12px', right: '12px', background: '#fa5252', color: 'white', padding: '4px 12px', borderRadius: '20px', fontSize: '0.75rem', fontWeight: 'bold' }}>
                      PREMIUM EBOOK
                    </div>
                  </div>

                  {/* Description & Action */}
                  <div style={{ flex: '1 1 300px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--primary)', backgroundColor: 'rgba(12,166,120,0.08)', padding: '6px 14px', borderRadius: '20px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                        <BookOpen size={14} /> {ebook.tag}
                      </div>
                      
                      {isOwner && (
                        <button 
                          onClick={() => handleEditMatClick(ebook)}
                          style={{ background: 'rgba(12,166,120,0.1)', color: 'var(--primary)', border: 'none', padding: '6px 12px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                        >
                          <Edit3 size={14} /> Edit
                        </button>
                      )}
                    </div>
                    
                    <h2 style={{ fontSize: '1.5rem', fontWeight: '900', color: 'var(--text-main)', margin: '0 0 4px 0', lineHeight: 1.25 }}>{ebook.title}</h2>
                    <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 12px 0' }}>
                      Dipublikasikan oleh:{' '}
                      {ebook.username ? (
                        <strong 
                          onClick={() => navigate(`/portfolio/${ebook.username.toLowerCase()}`)}
                          style={{ color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }}
                        >
                          @{ebook.username}
                        </strong>
                      ) : (
                        <strong style={{ color: 'var(--primary)' }}>Guest</strong>
                      )}{' '}
                      ({ebook.author})
                    </p>
                    <div className="custom-scrollbar" style={{ color: 'var(--text-muted)', lineHeight: 1.6, fontSize: '1rem', marginBottom: '24px', whiteSpace: 'pre-line', maxHeight: '140px', overflowY: 'auto', paddingRight: '12px' }}>
                      {ebook.desc}
                    </div>

                    <div style={{ background: 'var(--bg-color)', padding: '16px 20px', borderRadius: '16px', border: '1px solid var(--border-color)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px', marginBottom: '20px' }}>
                      <div>
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Status Akses Unduhan:</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>
                          {isKycVerifiedOrAdmin ? (
                            <span style={{ color: '#12b886', fontWeight: 'bold', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '6px' }}><ShieldCheck size={16} /> {isUserAdmin ? 'Akun Admin (Akses Penuh)' : 'Akun Terverifikasi (Akses Terbuka)'}</span>
                          ) : (
                            <span style={{ color: '#fa5252', fontWeight: 'bold', fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '6px' }}><Lock size={16} /> Perlu KYC Terverifikasi</span>
                          )}
                        </div>
                      </div>
                      <button 
                        onClick={async () => {
                          if (!user) {
                            if (setAuthModalInitialTab) setAuthModalInitialTab('login');
                            if (setIsAuthModalOpen) setIsAuthModalOpen(true);
                          } else if (!isKycVerifiedOrAdmin) {
                            alert(`⚠️ Akses Terkunci!\n\nUntuk mendownload Ebook '${ebook.title}' secara gratis, Anda harus berstatus KYC TERVERIFIKASI di sistem. Silakan selesaikan pengajuan KYC Anda di menu KYC Center pada halaman Wallet Dashboard.`);
                            window.location.hash = "/bamboochain/token-wallet";
                          } else {
                            const downloadUrl = ebook.pdf && ebook.pdf.startsWith('/assets/') ? '.' + ebook.pdf : ebook.pdf;
                            if (downloadUrl === 'chunked') {
                              alert("⏳ Sedang menyiapkan unduhan berkas PDF, mohon tunggu sebentar...");
                              try {
                                const chunksCollectionRef = collection(db, `premium_materials/${ebook.id}/pdf_chunks`);
                                const snap = await getDocs(chunksCollectionRef);
                                const sortedDocs = snap.docs
                                  .map(d => d.data())
                                  .sort((a, b) => a.index - b.index);
                                
                                const fullBase64 = sortedDocs.map(d => d.data).join('');
                                
                                // Convert base64 Data URL to Blob URL to bypass browser size limits
                                const parts = fullBase64.split(',');
                                const byteString = atob(parts[1]);
                                const mimeString = parts[0].split(':')[1].split(';')[0];
                                const ab = new ArrayBuffer(byteString.length);
                                const ia = new Uint8Array(ab);
                                for (let i = 0; i < byteString.length; i++) {
                                  ia[i] = byteString.charCodeAt(i);
                                }
                                const blob = new Blob([ab], { type: mimeString });
                                const blobUrl = URL.createObjectURL(blob);

                                const link = document.createElement('a');
                                link.href = blobUrl;
                                link.download = ebook.downloadName || 'materi.pdf';
                                link.click();
                                setTimeout(() => URL.revokeObjectURL(blobUrl), 100);
                              } catch (err) {
                                console.error("Error retrieving chunked PDF:", err);
                                alert("❌ Gagal mengunduh berkas: " + err.message);
                              }
                            } else if (downloadUrl && downloadUrl.startsWith('http')) {
                              window.open(downloadUrl, '_blank');
                            } else if (downloadUrl) {
                              const link = document.createElement('a');
                              link.href = downloadUrl;
                              link.download = ebook.downloadName || 'materi.pdf';
                              link.click();
                            }
                          }
                        }}
                        style={{
                          background: isKycVerifiedOrAdmin ? 'var(--primary)' : 'var(--text-muted)',
                          color: 'white',
                          border: 'none',
                          padding: '14px 28px',
                          borderRadius: '12px',
                          fontWeight: 'bold',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          boxShadow: isKycVerifiedOrAdmin ? '0 4px 15px rgba(12,166,120,0.25)' : 'none',
                          transition: 'background 0.2s'
                        }}
                      >
                        <DownloadCloud size={18} /> {isKycVerifiedOrAdmin ? 'Unduh PDF Gratis' : 'Verifikasi KYC & Unduh'}
                      </button>
                    </div>

                    {/* Social Interactions Footer */}
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '20px', borderTop: '1px solid var(--border-color)', paddingTop: '15px', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      <button 
                        onClick={() => handleLikeMat(ebook)}
                        style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '5px', color: alreadyLiked ? '#e03131' : 'var(--text-muted)', cursor: 'pointer', fontWeight: 'bold', padding: 0 }}
                      >
                        <Heart size={16} fill={alreadyLiked ? '#e03131' : 'none'} color={alreadyLiked ? '#e03131' : 'var(--text-muted)'} />
                        <span>{ebook.likes?.length || 0} Suka</span>
                      </button>

                      <button 
                        onClick={() => setExpandedComments(prev => ({ ...prev, [ebook.id]: !prev[ebook.id] }))}
                        style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--text-muted)', cursor: 'pointer', fontWeight: 'bold', padding: 0 }}
                      >
                        <MessageSquare size={16} color="var(--primary)" />
                        <span>{ebook.comments?.length || 0} Komentar</span>
                      </button>

                      <button 
                        onClick={() => handleShareMat(ebook)}
                        style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--text-muted)', cursor: 'pointer', fontWeight: 'bold', padding: 0 }}
                      >
                        <Share2 size={16} color="#228be6" />
                        <span>{ebook.sharesCount || 0} Bagikan</span>
                      </button>

                      <button 
                        onClick={() => setGiftMatId(giftMatId === ebook.id ? null : ebook.id)}
                        style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '5px', color: 'var(--text-muted)', cursor: 'pointer', fontWeight: 'bold', padding: 0 }}
                      >
                        <Gift size={16} color="#f59f00" />
                        <span>{ebook.gifts?.length || 0} Gift</span>
                      </button>
                    </div>

                    {/* Collapsible Tipping/Gift Form */}
                    {giftMatId === ebook.id && (
                      <div style={{ marginTop: '15px', background: 'var(--bg-color)', padding: '15px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                        <p style={{ margin: '0 0 10px 0', fontSize: '0.75rem', fontWeight: 'bold', color: 'var(--text-main)' }}>🎁 Kirim Insentif BMC Ke Penulis Ebook</p>
                        <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                          {['1', '5', '10', '25'].map(amt => (
                            <button 
                              key={amt} 
                              onClick={() => setGiftAmounts(prev => ({ ...prev, [ebook.id]: amt }))}
                              style={{ flex: 1, padding: '6px 0', borderRadius: '6px', border: (giftAmounts[ebook.id] || '1') === amt ? '2px solid #f59f00' : '1px solid var(--border-color)', background: (giftAmounts[ebook.id] || '1') === amt ? 'rgba(245,159,0,0.1)' : 'var(--bg-card)', color: (giftAmounts[ebook.id] || '1') === amt ? '#f59f00' : 'var(--text-main)', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer' }}
                            >
                              {amt} BMC
                            </button>
                          ))}
                        </div>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input 
                            type="number" 
                            value={giftAmounts[ebook.id] || '1'} 
                            onChange={(e) => setGiftAmounts(prev => ({ ...prev, [ebook.id]: e.target.value }))}
                            placeholder="Jumlah kustom..."
                            style={{ flex: 1, padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-card)', color: 'var(--text-main)', fontSize: '0.85rem' }}
                          />
                          <button 
                            onClick={() => handleSendGiftMat(ebook)}
                            disabled={giftingMatIds[ebook.id]}
                            style={{ background: '#f59f00', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            {giftingMatIds[ebook.id] ? 'Mengirim...' : 'Kirim Gift'}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Collapsible Comments Section */}
                    {expandedComments[ebook.id] && (
                      <div style={{ marginTop: '15px', borderTop: '1px solid var(--border-color)', paddingTop: '15px' }}>
                        <form onSubmit={(e) => handleAddCommentMat(e, ebook.id)} style={{ display: 'flex', gap: '8px', marginBottom: '15px' }}>
                          <input 
                            type="text" 
                            value={commentInputs[ebook.id] || ''} 
                            onChange={(e) => setCommentInputs(prev => ({ ...prev, [ebook.id]: e.target.value }))}
                            placeholder="Tulis komentar untuk materi ini..."
                            style={{ flex: 1, padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)', fontSize: '0.85rem' }}
                          />
                          <button type="submit" style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '8px 16px', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer' }}>Kirim</button>
                        </form>

                        <div style={{ maxHeight: '180px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                          {ebook.comments?.length === 0 ? (
                            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', margin: '10px 0' }}>Belum ada komentar.</p>
                          ) : (
                            ebook.comments?.map(comment => (
                              <div key={comment.id} style={{ fontSize: '0.85rem', borderBottom: '1px solid rgba(0,0,0,0.03)', paddingBottom: '6px' }}>
                                <strong style={{ color: 'var(--primary)' }}>@{comment.username}</strong>: <span style={{ color: 'var(--text-main)' }}>{comment.text}</span>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    )}

                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* SCIENCE & INSIGHT ARTICLES SECTION */}
        <div style={{ marginTop: '80px', marginBottom: '40px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '20px', marginBottom: '32px' }}>
            <div>
              <h2 style={{ fontSize: '1.8rem', color: 'var(--text-main)', margin: '0 0 8px 0', display: 'flex', alignItems: 'center', gap: '12px', fontWeight: '900', letterSpacing: '-0.5px' }}>
                <FileText size={28} color="var(--primary)" /> Kolom & Esai Ilmiah, Artikel & Tulisan, dari Pegiat bambu
              </h2>
              <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: '1.05rem' }}>Eksplorasi mendalam tentang bambu langsung dari para pegiat bambu.</p>
            </div>
            
            <button
              onClick={() => {
                if (!user) {
                  if (setAuthModalInitialTab) setAuthModalInitialTab('login');
                  if (setIsAuthModalOpen) setIsAuthModalOpen(true);
                } else if (!isKycVerifiedOrAdmin) {
                  alert("⚠️ Akses Ditolak!\n\nAnda harus berstatus KYC TERVERIFIKASI untuk berkontribusi menulis esai, artikel, atau tulisan di kolom ini. Silakan selesaikan pengajuan KYC Anda di menu KYC Center pada halaman Wallet Dashboard.");
                } else {
                  setIsWriterModalOpen(true);
                }
              }}
              style={{
                background: 'linear-gradient(135deg, var(--primary) 0%, #0ca678 100%)',
                color: 'white',
                border: 'none',
                padding: '12px 24px',
                borderRadius: '12px',
                fontWeight: 'bold',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                boxShadow: '0 4px 15px rgba(12,166,120,0.2)',
                transition: 'transform 0.2s'
              }}
              onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.03)'}
              onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
            >
              <Sparkles size={16} /> Tulis Artikel Baru
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '30px' }}>
            {allArticles.filter(art => 
              art.title?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              art.excerpt?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              art.author?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              art.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
              art.content?.toLowerCase().includes(searchQuery.toLowerCase())
            ).map((article) => (
              <div key={article.id} style={{ 
                background: 'var(--bg-card)', 
                border: '1px solid var(--border-color)', 
                borderRadius: '24px', 
                padding: '28px', 
                boxShadow: '0 10px 45px rgba(0,0,0,0.03)',
                display: 'flex',
                flexDirection: 'column',
                transition: 'transform 0.3s, border-color 0.3s',
                cursor: 'pointer'
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-6px)';
                e.currentTarget.style.borderColor = 'var(--primary)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'translateY(0)';
                e.currentTarget.style.borderColor = 'var(--border-color)';
              }}
              onClick={() => {
                if (article.approved !== false) {
                  setSelectedArticle(article);
                } else {
                  alert("ℹ️ Artikel Sedang Ditinjau Admin!\n\nEsai ilmiah ini baru saja Anda kirimkan dan saat ini sedang berada dalam antrean persetujuan admin. Anda dapat membaca rincian lengkapnya setelah disetujui.");
                }
              }}
              >
                {article.image && (
                  <div style={{ width: '100%', height: '180px', borderRadius: '16px', overflow: 'hidden', marginBottom: '16px', border: '1px solid var(--border-color)', position: 'relative' }}>
                    <img src={article.image} alt={article.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                  <span style={{ 
                    fontSize: '0.75rem', 
                    fontWeight: 'bold', 
                    color: article.approved !== false ? 'var(--primary)' : '#f59f00', 
                    backgroundColor: article.approved !== false ? 'rgba(12,166,120,0.08)' : 'rgba(245,159,0,0.08)', 
                    padding: '4px 10px', 
                    borderRadius: '12px', 
                    display: 'inline-flex', 
                    alignItems: 'center', 
                    gap: '4px' 
                  }}>
                    {article.approved !== false ? <Sparkles size={12} /> : <Clock size={12} />}
                    {article.approved !== false ? (article.category || 'Sains Bambu') : 'Menunggu Persetujuan Admin'}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                    <Clock size={12} /> {article.readTime}
                  </span>
                </div>

                <h3 style={{ fontSize: '1.15rem', fontWeight: '800', color: 'var(--text-main)', margin: '0 0 12px 0', lineHeight: '1.4' }}>
                  {article.title}
                </h3>

                <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: '1.6', margin: '0 0 16px 0' }}>
                  {article.excerpt}
                </p>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '16px 0', fontSize: '0.82rem', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', borderBottom: '1px solid var(--border-color)', padding: '10px 0' }} onClick={(e) => e.stopPropagation()}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                    <button 
                      onClick={(e) => handleLike(article.id, e)} 
                      style={{ background: 'none', border: 'none', color: isArticleLiked(article) ? '#fa5252' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontWeight: 'bold', padding: 0 }}
                    >
                      <Heart size={15} fill={isArticleLiked(article) ? '#fa5252' : 'none'} /> {getArticleLikesCount(article)}
                    </button>
                    <button 
                      onClick={() => { if (article.approved !== false) setSelectedArticle(article); }} 
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', fontWeight: 'bold', padding: 0 }}
                    >
                      <MessageSquare size={15} /> {getArticleComments(article).length}
                    </button>
                    <button 
                      onClick={(e) => handleShare(article.id, article.title, e)} 
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '5px', cursor: 'pointer', padding: 0, position: 'relative' }}
                    >
                      <Share2 size={15} /> {getArticleSharesCount(article)}
                    </button>
                  </div>
                  <button 
                    onClick={(e) => { e.stopPropagation(); setIsGiftModalOpen(article.id); }} 
                    style={{ background: 'rgba(245, 159, 0, 0.08)', border: 'none', color: '#f59f00', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontWeight: 'bold', padding: '4px 10px', borderRadius: '8px', fontSize: '0.75rem', transition: 'all 0.2s' }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(245, 159, 0, 0.15)'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(245, 159, 0, 0.08)'; }}
                  >
                    <Gift size={13} /> Gift
                  </button>
                </div>

                <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '16px', display: 'flex', alignItems: 'center', gap: '12px', marginTop: 'auto' }}>
                  <img 
                    src={article.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${article.username || 'user'}`} 
                    alt={article.author} 
                    style={{ 
                      width: '40px', 
                      height: '40px', 
                      borderRadius: '50%', 
                      background: '#f1f3f5', 
                      border: '1px solid var(--border-color)',
                      cursor: article.username ? 'pointer' : 'default' 
                    }} 
                    onClick={(e) => {
                      if (article.username) {
                        e.stopPropagation();
                        navigate(`/portfolio/${article.username.toLowerCase()}`);
                      }
                    }}
                  />
                  <div>
                    <div 
                      style={{ 
                        fontSize: '0.88rem', 
                        fontWeight: 'bold', 
                        color: 'var(--text-main)',
                        cursor: article.username ? 'pointer' : 'default'
                      }}
                      onClick={(e) => {
                        if (article.username) {
                          e.stopPropagation();
                          navigate(`/portfolio/${article.username.toLowerCase()}`);
                        }
                      }}
                      onMouseEnter={(e) => { if (article.username) e.currentTarget.style.color = 'var(--primary)'; }}
                      onMouseLeave={(e) => { if (article.username) e.currentTarget.style.color = 'var(--text-main)'; }}
                    >
                      {article.author}
                    </div>
                    {article.username ? (
                      <span 
                        style={{ fontSize: '0.75rem', color: 'var(--primary)', fontWeight: 'bold', cursor: 'pointer' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/portfolio/${article.username.toLowerCase()}`);
                        }}
                      >
                        @{article.username}
                      </span>
                    ) : (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{article.role}</div>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--primary)', fontWeight: 'bold', fontSize: '0.85rem', marginTop: '16px' }}>
                  Baca Artikel Lengkap <ChevronRight size={16} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* FULL ARTICLE MODAL READ OVERLAY */}
        {selectedArticle && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.75)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: isMobile ? 'flex-end' : 'center',
            justifyContent: 'center',
            zIndex: 100000,
            padding: isMobile ? 0 : '20px'
          }}
          onClick={() => { setSelectedArticle(null); setIsEditingArticle(false); }}
          >
            <div style={{
              background: 'var(--bg-card)',
              border: isMobile ? 'none' : '1px solid var(--border-color)',
              borderRadius: isMobile ? '20px 20px 0 0' : '28px',
              maxWidth: '820px',
              width: '100%',
              height: isMobile ? '94vh' : 'auto',
              maxHeight: isMobile ? '94vh' : '88vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px rgba(0,0,0,0.3)',
              overflow: 'hidden',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
            >
              {isEditingArticle ? (
                <>
                  {/* Close button */}
                  <button 
                    onClick={() => setIsEditingArticle(false)}
                    style={{ position: 'absolute', top: '20px', right: '20px', border: 'none', background: 'rgba(0,0,0,0.05)', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-main)', zIndex: 2 }}
                  >
                    <X size={18} />
                  </button>

                  <div style={{ padding: '30px 40px 20px 40px', borderBottom: '1px solid var(--border-color)', background: 'linear-gradient(180deg, rgba(12,166,120,0.03), transparent)' }}>
                    <h3 style={{ fontSize: '1.4rem', fontWeight: '900', color: 'var(--text-main)', margin: '0 0 8px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <Sparkles size={22} color="var(--primary)" /> Edit Artikel/Esai
                    </h3>
                    <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>
                      Perbarui isi tulisan atau kelola foto pendukung untuk artikel ini.
                    </p>
                  </div>

                  {/* Scrollable Form Body */}
                  <div style={{ overflowY: 'auto', padding: '30px 40px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Judul Artikel/Esai:</label>
                      <input 
                        type="text" 
                        value={editArticleForm.title} 
                        onChange={(e) => setEditArticleForm({...editArticleForm, title: e.target.value})}
                        placeholder="Contoh: Metodologi Pengawetan Bambu Tali Modern..."
                        style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                      <div>
                        <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Kategori:</label>
                        <select 
                          value={editArticleForm.category} 
                          onChange={(e) => setEditArticleForm({...editArticleForm, category: e.target.value})}
                          style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                        >
                          <option value="Sains Bambu">Sains Bambu</option>
                          <option value="Arsitektur Hijau">Arsitektur Hijau</option>
                          <option value="Ekologi Karbon">Ekologi Karbon</option>
                          <option value="Kearifan Lokal">Kearifan Lokal</option>
                          <option value="Budidaya Bambu">Budidaya Bambu</option>
                          <option value="Lainnya">Lainnya</option>
                        </select>
                      </div>
                      <div>
                        <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Estimasi Waktu Baca:</label>
                        <input 
                          type="text" 
                          value={editArticleForm.readTime} 
                          onChange={(e) => setEditArticleForm({...editArticleForm, readTime: e.target.value})}
                          placeholder="Contoh: 5 Menit Baca"
                          style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                        />
                      </div>
                    </div>

                    {editArticleForm.category === 'Lainnya' && (
                      <div style={{ animation: 'fadeIn 0.3s ease' }}>
                        <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Kategori Lainnya (Sebutkan):</label>
                        <input 
                          type="text" 
                          value={editArticleForm.otherCategory} 
                          onChange={(e) => setEditArticleForm({...editArticleForm, otherCategory: e.target.value})}
                          placeholder="Contoh: Kerajinan Bambu, Kebijakan Hijau, dll..."
                          style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                        />
                      </div>
                    )}

                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Ringkasan Singkat (Excerpt):</label>
                      <input 
                        type="text" 
                        value={editArticleForm.excerpt} 
                        onChange={(e) => setEditArticleForm({...editArticleForm, excerpt: e.target.value})}
                        placeholder="Tulis ringkasan 1-2 kalimat untuk kartu artikel..."
                        style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Konten / Isi Lengkap Tulisan:</label>
                      <textarea 
                        value={editArticleForm.content} 
                        onChange={(e) => setEditArticleForm({...editArticleForm, content: e.target.value})}
                        placeholder="Tuliskan analisis ilmiah lengkap Anda di sini per paragraf..."
                        style={{ width: '100%', minHeight: '180px', padding: '14px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)', fontFamily: 'inherit', resize: 'vertical', marginBottom: '16px' }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Foto / Gambar Pendukung (Opsional):</label>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                          <button
                            type="button"
                            onClick={() => document.getElementById('edit-article-image-upload').click()}
                            style={{
                              background: 'rgba(12,166,120,0.06)',
                              color: 'var(--primary)',
                              border: '1px dashed var(--primary)',
                              borderRadius: '12px',
                              padding: '12px 20px',
                              fontWeight: 'bold',
                              fontSize: '0.85rem',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              transition: 'background 0.2s'
                            }}
                          >
                            <Sparkles size={16} /> Tambah/Pilih Foto
                          </button>
                          <input 
                            id="edit-article-image-upload"
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={(e) => {
                              const files = Array.from(e.target.files);
                              if (files.length > 0) {
                                const newImages = [];
                                let loadedCount = 0;
                                files.forEach((file) => {
                                  const reader = new FileReader();
                                  reader.onload = async (uploadEvent) => {
                                    const base64 = uploadEvent.target.result;
                                    try {
                                      const compressed = await compressImage(base64, 800, 800, 0.55);
                                      newImages.push(compressed);
                                    } catch (err) {
                                      newImages.push(base64);
                                    }
                                    loadedCount++;
                                    if (loadedCount === files.length) {
                                      setEditArticleForm(prev => ({
                                        ...prev,
                                        images: [...(prev.images || []), ...newImages],
                                        image: prev.image || newImages[0]
                                      }));
                                    }
                                  };
                                  reader.readAsDataURL(file);
                                });
                              }
                            }}
                            style={{ display: 'none' }}
                          />
                          {((editArticleForm.images && editArticleForm.images.length > 0) || editArticleForm.image) && (
                            <button
                              type="button"
                              onClick={() => setEditArticleForm({ ...editArticleForm, image: '', images: [] })}
                              style={{
                                background: 'rgba(250,82,82,0.08)',
                                color: '#fa5252',
                                border: '1px solid rgba(250,82,82,0.2)',
                                borderRadius: '10px',
                                padding: '6px 12px',
                                fontWeight: 'bold',
                                fontSize: '0.75rem',
                                cursor: 'pointer'
                              }}
                            >
                              Hapus Semua Foto
                            </button>
                          )}
                        </div>
                        {editArticleForm.images && editArticleForm.images.length > 0 && (
                          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '10px' }}>
                            {editArticleForm.images.map((img, idx) => (
                              <div key={idx} style={{ position: 'relative', width: '80px', height: '80px', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)', background: '#f8f9fa' }}>
                                <img src={img} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const filtered = editArticleForm.images.filter((_, i) => i !== idx);
                                    setEditArticleForm({
                                      ...editArticleForm,
                                      images: filtered,
                                      image: filtered.length > 0 ? filtered[0] : ''
                                    });
                                  }}
                                  style={{
                                    position: 'absolute',
                                    top: '2px',
                                    right: '2px',
                                    width: '20px',
                                    height: '20px',
                                    borderRadius: '50%',
                                    background: 'rgba(250,82,82,0.85)',
                                    color: 'white',
                                    border: 'none',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '10px',
                                    cursor: 'pointer',
                                    padding: 0
                                  }}
                                >
                                  ✕
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Form Footer */}
                  <div style={{ padding: '20px 40px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--bg-card)' }}>
                    <button 
                      onClick={() => setIsEditingArticle(false)}
                      style={{ background: 'rgba(0,0,0,0.05)', color: 'var(--text-main)', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      Batal
                    </button>
                    <button 
                      onClick={handleEditArticleSubmit}
                      style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer', boxShadow: '0 4px 15px rgba(12,166,120,0.2)' }}
                    >
                      Simpan Perubahan
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Sleek Top Navigation Bar (Sticky / Fixed at top of modal) */}
                  <div style={{
                    padding: isMobile ? '10px 14px' : '14px 24px',
                    borderBottom: '1px solid var(--border-color)',
                    background: 'var(--bg-card)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    zIndex: 10,
                    flexShrink: 0
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1, marginRight: '10px' }}>
                      <button 
                        onClick={() => setSelectedArticle(null)}
                        style={{
                          border: 'none',
                          background: 'rgba(0,0,0,0.06)',
                          borderRadius: '50%',
                          width: '34px',
                          height: '34px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          color: 'var(--text-main)',
                          flexShrink: 0
                        }}
                        title="Tutup / Kembali"
                      >
                        <X size={18} />
                      </button>
                      <span style={{
                        fontSize: isMobile ? '0.72rem' : '0.78rem',
                        fontWeight: '700',
                        color: 'var(--primary)',
                        background: 'rgba(12,166,120,0.1)',
                        padding: '3px 10px',
                        borderRadius: '999px',
                        whiteSpace: 'nowrap',
                        textOverflow: 'ellipsis',
                        overflow: 'hidden',
                        maxWidth: isMobile ? '180px' : '320px'
                      }}>
                        <Sparkles size={11} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                        {selectedArticle.category || 'Esai Sains & Kearifan Bambu'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      {user && user.id === selectedArticle.userId && (
                        <button 
                          onClick={startEditingArticle}
                          style={{
                            border: 'none',
                            background: 'rgba(12,166,120,0.12)',
                            color: 'var(--primary)',
                            borderRadius: '10px',
                            padding: isMobile ? '5px 10px' : '7px 14px',
                            fontWeight: '700',
                            fontSize: isMobile ? '0.74rem' : '0.8rem',
                            cursor: 'pointer'
                          }}
                        >
                          Edit
                        </button>
                      )}
                      <button 
                        onClick={(e) => handleShare(selectedArticle.id, selectedArticle.title, e)} 
                        style={{
                          border: 'none',
                          background: 'rgba(0,0,0,0.05)',
                          borderRadius: '10px',
                          padding: isMobile ? '6px 10px' : '7px 14px',
                          color: 'var(--text-muted)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                          cursor: 'pointer',
                          fontSize: isMobile ? '0.75rem' : '0.82rem',
                          fontWeight: '700'
                        }}
                        title="Bagikan"
                      >
                        <Share2 size={15} /> <span>{isMobile ? '' : t('action_share')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Entire Article Content Scrolls Together Seamlessly */}
                  <div style={{ 
                    overflowY: 'auto', 
                    flex: 1, 
                    padding: isMobile ? '16px 16px 60px' : '32px 40px 60px',
                    WebkitOverflowScrolling: 'touch'
                  }}>
                    {/* Article Header Inside Scroll Container */}
                    <div style={{ marginBottom: isMobile ? '18px' : '26px' }}>
                      <h1 style={{ 
                        fontSize: isMobile ? '1.3rem' : '1.75rem', 
                        fontWeight: '900', 
                        color: 'var(--text-main)', 
                        margin: '0 0 14px 0', 
                        lineHeight: '1.35',
                        letterSpacing: '-0.3px'
                      }}>
                        {selectedArticle.title}
                      </h1>

                      {/* Author, Date & Read Time */}
                      <div style={{ 
                        display: 'flex', 
                        alignItems: 'center', 
                        justifyContent: 'space-between', 
                        gap: '12px', 
                        flexWrap: 'wrap', 
                        paddingBottom: '14px', 
                        borderBottom: '1px solid var(--border-color)' 
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <img 
                            src={selectedArticle.avatar || `https://api.dicebear.com/7.x/avataaars/svg?seed=${selectedArticle.username || 'user'}`} 
                            alt={selectedArticle.author} 
                            style={{ 
                              width: isMobile ? '40px' : '46px', 
                              height: isMobile ? '40px' : '46px', 
                              borderRadius: '50%', 
                              background: '#f1f3f5', 
                              border: '1px solid var(--border-color)',
                              cursor: selectedArticle.username ? 'pointer' : 'default',
                              flexShrink: 0
                            }} 
                            onClick={() => {
                              if (selectedArticle.username) {
                                setSelectedArticle(null);
                                navigate(`/portfolio/${selectedArticle.username.toLowerCase()}`);
                              }
                            }}
                          />
                          <div>
                            <div 
                              style={{ 
                                fontSize: isMobile ? '0.88rem' : '0.95rem', 
                                fontWeight: 'bold', 
                                color: 'var(--text-main)',
                                cursor: selectedArticle.username ? 'pointer' : 'default'
                              }}
                              onClick={() => {
                                if (selectedArticle.username) {
                                  setSelectedArticle(null);
                                  navigate(`/portfolio/${selectedArticle.username.toLowerCase()}`);
                                }
                              }}
                            >
                              {selectedArticle.author}
                            </div>
                            {selectedArticle.username ? (
                              <span 
                                style={{ fontSize: '0.75rem', color: 'var(--primary)', fontWeight: 'bold', cursor: 'pointer' }}
                                onClick={() => {
                                  setSelectedArticle(null);
                                  navigate(`/portfolio/${selectedArticle.username.toLowerCase()}`);
                                }}
                              >
                                @{selectedArticle.username}
                              </span>
                            ) : (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{selectedArticle.role}</div>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '12px', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Calendar size={13} /> {selectedArticle.date}</span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Clock size={13} /> {selectedArticle.readTime}</span>
                        </div>
                      </div>

                      {/* Social Action Bar */}
                      <div style={{ 
                        display: 'flex', 
                        justifyContent: 'space-between', 
                        alignItems: 'center', 
                        marginTop: '12px', 
                        paddingTop: '6px',
                        gap: '8px', 
                        flexWrap: 'wrap' 
                      }}>
                        <div style={{ display: 'flex', gap: isMobile ? '16px' : '22px', alignItems: 'center' }}>
                          <button 
                            onClick={(e) => handleLike(selectedArticle.id, e)} 
                            style={{ background: 'none', border: 'none', color: isArticleLiked(selectedArticle) ? '#fa5252' : 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: isMobile ? '0.84rem' : '0.92rem' }}
                          >
                            <Heart size={18} fill={isArticleLiked(selectedArticle) ? '#fa5252' : 'none'} /> {getArticleLikesCount(selectedArticle)} {isMobile ? '' : t('action_like')}
                          </button>
                          <span style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', fontSize: isMobile ? '0.84rem' : '0.92rem' }}>
                            <MessageSquare size={18} /> {getArticleComments(selectedArticle).length} {isMobile ? '' : t('action_comment')}
                          </span>
                          <button 
                            onClick={(e) => handleShare(selectedArticle.id, selectedArticle.title, e)} 
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', fontWeight: 'bold', fontSize: isMobile ? '0.84rem' : '0.92rem' }}
                          >
                            <Share2 size={18} /> {getArticleSharesCount(selectedArticle)} {isMobile ? '' : t('action_share')}
                          </button>
                        </div>

                        <button 
                          onClick={(e) => { e.stopPropagation(); setIsGiftModalOpen(selectedArticle.id); }} 
                          style={{ 
                            background: 'linear-gradient(135deg, #f59f00 0%, #e67e22 100%)', 
                            border: 'none', 
                            color: 'white', 
                            display: 'flex', 
                            alignItems: 'center', 
                            gap: '6px', 
                            cursor: 'pointer', 
                            fontWeight: 'bold', 
                            padding: isMobile ? '7px 12px' : '8px 16px', 
                            borderRadius: '10px', 
                            fontSize: isMobile ? '0.78rem' : '0.85rem', 
                            boxShadow: '0 4px 10px rgba(245,159,0,0.25)' 
                          }}
                        >
                          <Gift size={15} /> Kirim {t('action_gift')}
                        </button>
                      </div>
                    </div>

                    {/* Image Gallery / Slider */}
                    {selectedArticle.images && selectedArticle.images.length > 1 ? (
                      <div style={{ position: 'relative', width: '100%', marginBottom: '24px' }}>
                        {/* Horizontal scroll container with scroll snap */}
                        <div 
                          ref={articleImageContainerRef}
                          onScroll={handleArticleImageScroll}
                          style={{
                            display: 'flex',
                            overflowX: 'auto',
                            scrollSnapType: 'x mandatory',
                            scrollBehavior: 'smooth',
                            borderRadius: '20px',
                            background: '#fdfdfd',
                            border: '1px solid var(--border-color)',
                            maxHeight: '480px',
                            msOverflowStyle: 'none',
                            scrollbarWidth: 'none'
                          }}
                          className="hide-scrollbar"
                        >
                          {selectedArticle.images.map((img, idx) => (
                            <div 
                              key={idx} 
                              style={{
                                minWidth: '100%',
                                maxHeight: '480px',
                                display: 'flex',
                                justifyContent: 'center',
                                alignItems: 'center',
                                scrollSnapAlign: 'start',
                                background: '#fdfdfd'
                              }}
                            >
                              <img 
                                src={img} 
                                alt={`Slide ${idx + 1}`} 
                                style={{ 
                                  maxWidth: '100%', 
                                  maxHeight: '480px', 
                                  objectFit: 'contain',
                                  width: 'auto',
                                  height: 'auto'
                                }} 
                              />
                            </div>
                          ))}
                        </div>

                        {/* Navigation Buttons (Left/Right Arrows) */}
                        <button
                          onClick={handlePrevArticleImg}
                          style={{
                            position: 'absolute',
                            top: '50%',
                            left: '16px',
                            transform: 'translateY(-50%)',
                            background: 'rgba(255,255,255,0.9)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '50%',
                            width: '40px',
                            height: '40px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                            zIndex: 10,
                            color: 'var(--text-main)',
                            transition: 'background 0.2s'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#ffffff'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.9)'}
                        >
                          <ChevronLeft size={20} />
                        </button>

                        <button
                          onClick={handleNextArticleImg}
                          style={{
                            position: 'absolute',
                            top: '50%',
                            right: '16px',
                            transform: 'translateY(-50%)',
                            background: 'rgba(255,255,255,0.9)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '50%',
                            width: '40px',
                            height: '40px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
                            zIndex: 10,
                            color: 'var(--text-main)',
                            transition: 'background 0.2s'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = '#ffffff'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.9)'}
                        >
                          <ChevronRight size={20} />
                        </button>

                        {/* Dot Indicators */}
                        <div style={{
                          display: 'flex',
                          justifyContent: 'center',
                          gap: '8px',
                          marginTop: '12px'
                        }}>
                          {selectedArticle.images.map((_, idx) => (
                            <button
                              key={idx}
                              onClick={() => scrollToArticleImage(idx)}
                              style={{
                                width: currentArticleImgIdx === idx ? '24px' : '8px',
                                height: '8px',
                                borderRadius: '4px',
                                background: currentArticleImgIdx === idx ? 'var(--primary)' : 'rgba(0,0,0,0.15)',
                                border: 'none',
                                cursor: 'pointer',
                                transition: 'all 0.3s ease',
                                padding: 0
                              }}
                            />
                          ))}
                        </div>
                      </div>
                    ) : (selectedArticle.image || (selectedArticle.images && selectedArticle.images[0])) ? (
                      <div style={{ width: '100%', maxHeight: '480px', display: 'flex', justifyContent: 'center', alignItems: 'center', background: '#fdfdfd', borderRadius: '20px', overflow: 'hidden', marginBottom: '24px', border: '1px solid var(--border-color)' }}>
                        <img src={selectedArticle.image || selectedArticle.images[0]} alt={selectedArticle.title} style={{ maxWidth: '100%', maxHeight: '480px', objectFit: 'contain' }} />
                      </div>
                    ) : null}

                    {/* Paragraphs */}
                    {selectedArticle.content.split('\n\n').map((para, i) => (
                      <p key={i} style={{ margin: '0 0 18px 0', whiteSpace: 'pre-line', fontSize: isMobile ? '0.96rem' : '1.04rem', lineHeight: '1.8', color: 'var(--text-main)' }}>{para}</p>
                    ))}

                    {/* Comments Section */}
                    <div style={{ marginTop: '36px', borderTop: '2px solid var(--border-color)', paddingTop: '24px' }}>
                      <h3 style={{ fontSize: isMobile ? '1.1rem' : '1.25rem', fontWeight: '900', color: 'var(--text-main)', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <MessageSquare size={18} color="var(--primary)" /> Diskusi & Komentar ({getArticleComments(selectedArticle).length})
                      </h3>

                      {/* Comments List */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: '24px' }}>
                        {getArticleComments(selectedArticle).map((comm, idx) => (
                          <div key={idx} style={{ background: '#f8f9fa', borderRadius: '14px', padding: '14px 16px', border: '1px solid #e9ecef' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <div style={{ width: '26px', height: '26px', borderRadius: '50%', background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '0.75rem' }}>
                                  {comm.user.charAt(0).toUpperCase()}
                                </div>
                                <span style={{ fontWeight: 'bold', fontSize: '0.85rem', color: 'var(--text-main)' }}>{comm.user}</span>
                              </div>
                              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{comm.date}</span>
                            </div>
                            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-main)', lineHeight: '1.5' }}>{comm.text}</p>
                          </div>
                        ))}
                      </div>

                      {/* Add Comment Input Form */}
                      <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', background: '#f8f9fa', borderRadius: '16px', padding: '12px', border: '1px solid #e9ecef' }}>
                        <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: '#fa5252', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', fontSize: '0.85rem', flexShrink: 0 }}>
                          {(user?.displayName || user?.email?.charAt(0) || "P").toUpperCase()}
                        </div>
                        <div style={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                          <textarea
                            value={newCommentText}
                            onChange={(e) => setNewCommentText(e.target.value)}
                            placeholder="Tulis ulasan ilmiah atau tanggapan Anda..."
                            style={{
                              width: '100%',
                              minHeight: '70px',
                              border: '1px solid #dee2e6',
                              borderRadius: '10px',
                              padding: '10px',
                              fontSize: '0.86rem',
                              color: 'var(--text-main)',
                              background: 'white',
                              fontFamily: 'inherit',
                              resize: 'vertical',
                              outline: 'none',
                              boxSizing: 'border-box'
                            }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            <button
                              onClick={() => handleAddComment(selectedArticle.id)}
                              style={{
                                background: 'var(--primary)',
                                color: 'white',
                                border: 'none',
                                padding: '8px 16px',
                                borderRadius: '8px',
                                fontWeight: 'bold',
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                boxShadow: '0 4px 12px rgba(12,166,120,0.2)'
                              }}
                            >
                              <Send size={13} /> Kirim Komentar
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Finished Reading CTA Button at the bottom of the article */}
                    <div style={{ textAlign: 'center', marginTop: '36px', paddingBottom: '20px' }}>
                      <button 
                        onClick={() => setSelectedArticle(null)}
                        style={{
                          background: 'var(--primary)',
                          color: 'white',
                          border: 'none',
                          padding: isMobile ? '12px 24px' : '14px 32px',
                          borderRadius: '12px',
                          fontWeight: '800',
                          fontSize: isMobile ? '0.86rem' : '0.92rem',
                          cursor: 'pointer',
                          boxShadow: '0 4px 15px rgba(12,166,120,0.25)'
                        }}
                      >
                        ✓ Selesai Membaca & Tutup
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* GIFT MODAL OVERLAY */}
        {isGiftModalOpen && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100005,
            padding: '20px'
          }}
          onClick={() => { if (giftStatus !== 'processing') setIsGiftModalOpen(null); }}
          >
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: '24px',
              maxWidth: '450px',
              width: '100%',
              padding: '30px',
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
            >
              {giftStatus !== 'processing' && (
                <button 
                  onClick={() => setIsGiftModalOpen(null)}
                  style={{ position: 'absolute', top: '20px', right: '20px', border: 'none', background: 'rgba(0,0,0,0.05)', borderRadius: '50%', width: '30px', height: '30px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-main)' }}
                >
                  <X size={16} />
                </button>
              )}

              <div style={{ textAlign: 'center', marginBottom: '24px' }}>
                <div style={{ background: 'rgba(245, 159, 0, 0.1)', color: '#f59f00', padding: '16px', borderRadius: '50%', width: 'fit-content', margin: '0 auto 16px auto' }}>
                  <Gift size={32} />
                </div>
                <h3 style={{ fontSize: '1.25rem', fontWeight: '900', color: 'var(--text-main)', margin: '0 0 8px 0' }}>Kirim Apresiasi Token (Gift)</h3>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>
                  Berikan kontribusi BMC Token sebagai bentuk dukungan ilmiah kepada penulis artikel.
                </p>
              </div>

              {giftStatus === 'idle' && (
                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '10px' }}>Pilih Jumlah Gift (BMC):</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '10px', marginBottom: '20px' }}>
                    {["1", "5", "10", "25"].map((amt) => (
                      <button
                        key={amt}
                        onClick={() => setGiftAmount(amt)}
                        style={{
                          background: giftAmount === amt ? 'var(--primary)' : 'rgba(0,0,0,0.02)',
                          color: giftAmount === amt ? 'white' : 'var(--text-main)',
                          border: giftAmount === amt ? 'none' : '1px solid var(--border-color)',
                          borderRadius: '10px',
                          padding: '10px 0',
                          fontWeight: 'bold',
                          cursor: 'pointer',
                          transition: 'all 0.2s'
                        }}
                      >
                        {amt}
                      </button>
                    ))}
                  </div>

                  <div style={{ marginBottom: '24px' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Jumlah Kustom:</label>
                    <input 
                      type="number" 
                      value={giftAmount} 
                      onChange={(e) => setGiftAmount(e.target.value)}
                      placeholder="Masukkan jumlah BMC..."
                      style={{
                        width: '100%',
                        padding: '12px',
                        border: '1px solid var(--border-color)',
                        borderRadius: '12px',
                        fontSize: '0.95rem',
                        background: 'white',
                        outline: 'none',
                        color: 'var(--text-main)'
                      }}
                    />
                  </div>

                  <button
                    onClick={handleSendGift}
                    style={{
                      width: '100%',
                      background: 'var(--primary)',
                      color: 'white',
                      border: 'none',
                      padding: '14px',
                      borderRadius: '12px',
                      fontWeight: 'bold',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 4px 15px rgba(12,166,120,0.2)'
                    }}
                  >
                    <Gift size={18} /> Kirim {giftAmount} BMC
                  </button>
                </div>
              )}

              {giftStatus === 'processing' && (
                <div style={{ textAlign: 'center', padding: '20px 0' }}>
                  <div style={{ border: '4px solid rgba(12,166,120,0.1)', borderTop: '4px solid var(--primary)', borderRadius: '50%', width: '40px', height: '40px', animation: 'spin 1s linear infinite', margin: '0 auto 20px auto' }}></div>
                  <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
                  <p style={{ fontSize: '0.95rem', fontWeight: 'bold', color: 'var(--text-main)' }}>Mengamankan Transaksi On-Chain...</p>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Silakan tunggu beberapa saat.</p>
                </div>
              )}

              {giftStatus === 'success' && (
                <div style={{ textAlign: 'center', padding: '10px 0' }}>
                  <div style={{ color: 'var(--primary)', fontSize: '2.5rem', marginBottom: '16px' }}>🎉</div>
                  <h4 style={{ fontSize: '1.1rem', fontWeight: 'bold', color: 'var(--text-main)', margin: '0 0 8px 0' }}>Transaksi Berhasil!</h4>
                  <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                    Hadiah berupa <strong>{giftAmount} BMC</strong> telah sukses terkirim ke alamat dompet penulis sebagai bentuk apresiasi orisinalitas ilmiah. Terima kasih atas partisipasi aktif Anda!
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* UPLOAD PREMIUM MATERIAL MODAL OVERLAY */}
        {isUploadMatModalOpen && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100005,
            padding: '20px'
          }}
          onClick={() => setIsUploadMatModalOpen(false)}
          >
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: '28px',
              maxWidth: '650px',
              width: '100%',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px rgba(0,0,0,0.25)',
              overflow: 'hidden',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => setIsUploadMatModalOpen(false)}
                style={{ position: 'absolute', top: '20px', right: '20px', border: 'none', background: 'rgba(0,0,0,0.05)', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-main)' }}
              >
                <X size={18} />
              </button>

              <div style={{ padding: '30px 40px 20px 40px', borderBottom: '1px solid var(--border-color)', background: 'linear-gradient(180deg, rgba(12,166,120,0.03), transparent)' }}>
                <h3 style={{ fontSize: '1.4rem', fontWeight: '900', color: 'var(--text-main)', margin: '0 0 8px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <UploadCloud size={22} color="var(--primary)" /> Unggah Materi Riset & Ebook Premium
                </h3>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>
                  Publikasikan pedoman konstruksi, analisis pasar, pitchdeck, atau jurnal riset Anda secara langsung.
                </p>
              </div>

              <form onSubmit={handleUploadMatSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
                <div style={{ overflowY: 'auto', padding: '30px 40px', display: 'flex', flexDirection: 'column', gap: '20px', flex: 1 }}>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Judul Ebook/Materi:</label>
                    <input 
                      type="text" 
                      value={newMatForm.title} 
                      onChange={(e) => setNewMatForm({...newMatForm, title: e.target.value})}
                      placeholder="Contoh: Pedoman Desain Bambu Seismik..."
                      style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)' }}
                      required
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Kategori / Tag:</label>
                      <select 
                        value={newMatForm.tag} 
                        onChange={(e) => setNewMatForm({...newMatForm, tag: e.target.value})}
                        style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)' }}
                      >
                        <option value="Pustaka Relawan Hijau">Pustaka Relawan Hijau</option>
                        <option value="Panduan Strategis Bisnis">Panduan Strategis Bisnis</option>
                        <option value="Transformasi Digital & Investasi">Transformasi Digital & Investasi</option>
                        <option value="Sains Konstruksi">Sains Konstruksi</option>
                        <option value="Kebijakan & Karbon">Kebijakan & Karbon</option>
                        <option value="Lainnya">Lainnya (Kategori Kustom)</option>
                      </select>

                      {newMatForm.tag === 'Lainnya' && (
                        <div style={{ marginTop: '12px' }}>
                          <label style={{ fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>Kategori Baru / Kustom:</label>
                          <input 
                            type="text"
                            value={customTagNew}
                            onChange={(e) => setCustomTagNew(e.target.value)}
                            placeholder="Contoh: Arsitektur Tradisional..."
                            style={{ width: '100%', padding: '10px 12px', border: '1px solid var(--border-color)', borderRadius: '10px', fontSize: '0.85rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)' }}
                            required
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Deskripsi Lengkap:</label>
                    <textarea 
                      value={newMatForm.desc} 
                      onChange={(e) => setNewMatForm({...newMatForm, desc: e.target.value})}
                      placeholder="Tuliskan rangkuman dan apa yang dipelajari dari materi ini..."
                      style={{ width: '100%', minHeight: '120px', padding: '14px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)', fontFamily: 'inherit', resize: 'vertical' }}
                      required
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Cover Ebook (Gambar):</label>
                      <button
                        type="button"
                        onClick={() => document.getElementById('new-mat-cover-input').click()}
                        style={{ width: '100%', background: 'rgba(12,166,120,0.05)', color: 'var(--primary)', border: '1px dashed var(--primary)', borderRadius: '12px', padding: '10px 14px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                      >
                        <UploadCloud size={16} /> {newMatForm.cover ? "Ubah Cover" : "Pilih Cover"}
                      </button>
                      <input 
                        id="new-mat-cover-input"
                        type="file"
                        accept="image/*"
                        onChange={handleUploadCoverChange}
                        style={{ display: 'none' }}
                      />
                      {newMatForm.cover && (
                        <div style={{ marginTop: '8px', position: 'relative', width: '100px', height: '70px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                          <img src={newMatForm.cover} alt="Cover Preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                        </div>
                      )}
                    </div>

                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Dokumen PDF (Maks 10MB):</label>
                      <button
                        type="button"
                        onClick={() => document.getElementById('new-mat-pdf-input').click()}
                        style={{ width: '100%', background: 'rgba(12,166,120,0.05)', color: 'var(--primary)', border: '1px dashed var(--primary)', borderRadius: '12px', padding: '10px 14px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                      >
                        <FileText size={16} /> {newMatForm.downloadName ? "Ubah PDF" : "Pilih PDF"}
                      </button>
                      <input 
                        id="new-mat-pdf-input"
                        type="file"
                        accept=".pdf"
                        onChange={handleUploadPdfChange}
                        style={{ display: 'none' }}
                      />
                      {newMatForm.downloadName && (
                        <p style={{ margin: '8px 0 0 0', fontSize: '0.75rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          📄 {newMatForm.downloadName}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ padding: '20px 40px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--bg-card)' }}>
                  <button 
                    type="button"
                    onClick={() => setIsUploadMatModalOpen(false)}
                    style={{ background: 'rgba(0,0,0,0.05)', color: 'var(--text-main)', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    Batal
                  </button>
                  <button 
                    type="submit"
                    disabled={isUploading}
                    style={{ background: isUploading ? 'var(--text-muted)' : 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: isUploading ? 'not-allowed' : 'pointer', boxShadow: '0 4px 15px rgba(12,166,120,0.2)' }}
                  >
                    {isUploading ? 'Mengunggah...' : 'Unggah Sekarang'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* EDIT PREMIUM MATERIAL MODAL OVERLAY */}
        {isEditMatModalOpen && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100005,
            padding: '20px'
          }}
          onClick={() => setIsEditMatModalOpen(false)}
          >
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: '28px',
              maxWidth: '650px',
              width: '100%',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px rgba(0,0,0,0.25)',
              overflow: 'hidden',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
            >
              <button 
                onClick={() => setIsEditMatModalOpen(false)}
                style={{ position: 'absolute', top: '20px', right: '20px', border: 'none', background: 'rgba(0,0,0,0.05)', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-main)' }}
              >
                <X size={18} />
              </button>

              <div style={{ padding: '30px 40px 20px 40px', borderBottom: '1px solid var(--border-color)', background: 'linear-gradient(180deg, rgba(12,166,120,0.03), transparent)' }}>
                <h3 style={{ fontSize: '1.4rem', fontWeight: '900', color: 'var(--text-main)', margin: '0 0 8px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Edit3 size={22} color="var(--primary)" /> Edit Materi Riset & Ebook Premium
                </h3>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>
                  Perbarui isi materi, cover, atau file PDF riset premium Anda.
                </p>
              </div>

              <form onSubmit={handleEditMatSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
                <div style={{ overflowY: 'auto', padding: '30px 40px', display: 'flex', flexDirection: 'column', gap: '20px', flex: 1 }}>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Judul Ebook/Materi:</label>
                    <input 
                      type="text" 
                      value={editMatForm.title} 
                      onChange={(e) => setEditMatForm({...editMatForm, title: e.target.value})}
                      placeholder="Judul Ebook..."
                      style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)' }}
                      required
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px' }}>
                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Kategori / Tag:</label>
                      <select 
                        value={editMatForm.tag} 
                        onChange={(e) => setEditMatForm({...editMatForm, tag: e.target.value})}
                        style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)' }}
                      >
                        <option value="Pustaka Relawan Hijau">Pustaka Relawan Hijau</option>
                        <option value="Panduan Strategis Bisnis">Panduan Strategis Bisnis</option>
                        <option value="Transformasi Digital & Investasi">Transformasi Digital & Investasi</option>
                        <option value="Sains Konstruksi">Sains Konstruksi</option>
                        <option value="Kebijakan & Karbon">Kebijakan & Karbon</option>
                        <option value="Lainnya">Lainnya (Kategori Kustom)</option>
                      </select>

                      {editMatForm.tag === 'Lainnya' && (
                        <div style={{ marginTop: '12px' }}>
                          <label style={{ fontSize: '0.8rem', fontWeight: 'bold', color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>Kategori Baru / Kustom:</label>
                          <input 
                            type="text"
                            value={customTagEdit}
                            onChange={(e) => setCustomTagEdit(e.target.value)}
                            placeholder="Contoh: Arsitektur Tradisional..."
                            style={{ width: '100%', padding: '10px 12px', border: '1px solid var(--border-color)', borderRadius: '10px', fontSize: '0.85rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)' }}
                            required
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Deskripsi Lengkap:</label>
                    <textarea 
                      value={editMatForm.desc} 
                      onChange={(e) => setEditMatForm({...editMatForm, desc: e.target.value})}
                      placeholder="Tuliskan deskripsi..."
                      style={{ width: '100%', minHeight: '120px', padding: '14px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'var(--bg-card)', color: 'var(--text-main)', fontFamily: 'inherit', resize: 'vertical' }}
                      required
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Cover Ebook (Gambar):</label>
                      <button
                        type="button"
                        onClick={() => document.getElementById('edit-mat-cover-input').click()}
                        style={{ width: '100%', background: 'rgba(12,166,120,0.05)', color: 'var(--primary)', border: '1px dashed var(--primary)', borderRadius: '12px', padding: '10px 14px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                      >
                        <UploadCloud size={16} /> Ubah Cover
                      </button>
                      <input 
                        id="edit-mat-cover-input"
                        type="file"
                        accept="image/*"
                        onChange={handleEditCoverChange}
                        style={{ display: 'none' }}
                      />
                      {editMatForm.cover && (
                        <div style={{ marginTop: '8px', position: 'relative', width: '100px', height: '70px', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                          <img src={editMatForm.cover} alt="Cover Preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                        </div>
                      )}
                    </div>

                    <div>
                      <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Dokumen PDF (Maks 10MB):</label>
                      <button
                        type="button"
                        onClick={() => document.getElementById('edit-mat-pdf-input').click()}
                        style={{ width: '100%', background: 'rgba(12,166,120,0.05)', color: 'var(--primary)', border: '1px dashed var(--primary)', borderRadius: '12px', padding: '10px 14px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                      >
                        <FileText size={16} /> Ubah PDF
                      </button>
                      <input 
                        id="edit-mat-pdf-input"
                        type="file"
                        accept=".pdf"
                        onChange={handleEditPdfChange}
                        style={{ display: 'none' }}
                      />
                      {editMatForm.downloadName && (
                        <p style={{ margin: '8px 0 0 0', fontSize: '0.75rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          📄 {editMatForm.downloadName}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <div style={{ padding: '20px 40px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--bg-card)' }}>
                  <button 
                    type="button"
                    onClick={() => setIsEditMatModalOpen(false)}
                    style={{ background: 'rgba(0,0,0,0.05)', color: 'var(--text-main)', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    Batal
                  </button>
                  <button 
                    type="submit"
                    disabled={isUploading}
                    style={{ background: isUploading ? 'var(--text-muted)' : 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: isUploading ? 'not-allowed' : 'pointer', boxShadow: '0 4px 15px rgba(12,166,120,0.2)' }}
                  >
                    {isUploading ? 'Menyimpan...' : 'Simpan Perubahan'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* WRITER SUBMISSION MODAL OVERLAY */}
        {isWriterModalOpen && (
          <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(8px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 100005,
            padding: '20px'
          }}
          onClick={() => setIsWriterModalOpen(false)}
          >
            <div style={{
              background: 'var(--bg-card)',
              border: '1px solid var(--border-color)',
              borderRadius: '28px',
              maxWidth: '650px',
              width: '100%',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px rgba(0,0,0,0.25)',
              overflow: 'hidden',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
            >
              {/* Close button */}
              <button 
                onClick={() => setIsWriterModalOpen(false)}
                style={{ position: 'absolute', top: '20px', right: '20px', border: 'none', background: 'rgba(0,0,0,0.05)', borderRadius: '50%', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--text-main)' }}
              >
                <X size={18} />
              </button>

              <div style={{ padding: '30px 40px 20px 40px', borderBottom: '1px solid var(--border-color)', background: 'linear-gradient(180deg, rgba(12,166,120,0.03), transparent)' }}>
                <h3 style={{ fontSize: '1.4rem', fontWeight: '900', color: 'var(--text-main)', margin: '0 0 8px 0', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Sparkles size={22} color="var(--primary)" /> Buat Esai & Tulisan Pegiat Baru
                </h3>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', margin: 0 }}>
                  Bagikan hasil riset, metodologi, arsitektur modular, atau kearifan lokal Anda ke komunitas hijau dunia.
                </p>
              </div>

              {/* Scrollable Form Body */}
              <div style={{ overflowY: 'auto', padding: '30px 40px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Judul Artikel/Esai:</label>
                  <input 
                    type="text" 
                    value={newArticleForm.title} 
                    onChange={(e) => setNewArticleForm({...newArticleForm, title: e.target.value})}
                    placeholder="Contoh: Metodologi Pengawetan Bambu Tali Modern..."
                    style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Kategori:</label>
                    <select 
                      value={newArticleForm.category} 
                      onChange={(e) => setNewArticleForm({...newArticleForm, category: e.target.value})}
                      style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                    >
                      <option value="Sains Bambu">Sains Bambu</option>
                      <option value="Arsitektur Hijau">Arsitektur Hijau</option>
                      <option value="Ekologi Karbon">Ekologi Karbon</option>
                      <option value="Kearifan Lokal">Kearifan Lokal</option>
                      <option value="Budidaya Bambu">Budidaya Bambu</option>
                      <option value="Lainnya">Lainnya</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Estimasi Waktu Baca:</label>
                    <input 
                      type="text" 
                      value={newArticleForm.readTime} 
                      onChange={(e) => setNewArticleForm({...newArticleForm, readTime: e.target.value})}
                      placeholder="Contoh: 5 Menit Baca"
                      style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                    />
                  </div>
                </div>

                {newArticleForm.category === 'Lainnya' && (
                  <div style={{ animation: 'fadeIn 0.3s ease' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Kategori Lainnya (Sebutkan):</label>
                    <input 
                      type="text" 
                      value={newArticleForm.otherCategory} 
                      onChange={(e) => setNewArticleForm({...newArticleForm, otherCategory: e.target.value})}
                      placeholder="Contoh: Kerajinan Bambu, Kebijakan Hijau, dll..."
                      style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                    />
                  </div>
                )}

                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Ringkasan Singkat (Excerpt):</label>
                  <input 
                    type="text" 
                    value={newArticleForm.excerpt} 
                    onChange={(e) => setNewArticleForm({...newArticleForm, excerpt: e.target.value})}
                    placeholder="Tulis ringkasan 1-2 kalimat untuk kartu artikel..."
                    style={{ width: '100%', padding: '12px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Konten / Isi Lengkap Tulisan:</label>
                  <textarea 
                    value={newArticleForm.content} 
                    onChange={(e) => setNewArticleForm({...newArticleForm, content: e.target.value})}
                    placeholder="Tuliskan analisis ilmiah lengkap Anda di sini per paragraf..."
                    style={{ width: '100%', minHeight: '180px', padding: '14px', border: '1px solid var(--border-color)', borderRadius: '12px', fontSize: '0.9rem', outline: 'none', background: 'white', color: 'var(--text-main)', fontFamily: 'inherit', resize: 'vertical', marginBottom: '16px' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '0.85rem', fontWeight: 'bold', color: 'var(--text-main)', display: 'block', marginBottom: '8px' }}>Foto / Gambar Pendukung (Opsional):</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() => document.getElementById('article-image-upload').click()}
                        style={{
                          background: 'rgba(12,166,120,0.06)',
                          color: 'var(--primary)',
                          border: '1px dashed var(--primary)',
                          borderRadius: '12px',
                          padding: '12px 20px',
                          fontWeight: 'bold',
                          fontSize: '0.85rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          transition: 'background 0.2s'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(12,166,120,0.1)'}
                        onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(12,166,120,0.06)'}
                      >
                        <Sparkles size={16} /> Pilih Foto Artikel
                      </button>
                       <input 
                        id="article-image-upload"
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => {
                          const files = Array.from(e.target.files);
                          if (files.length > 0) {
                            const newImages = [];
                            let loadedCount = 0;
                            files.forEach((file) => {
                              const reader = new FileReader();
                              reader.onload = async (uploadEvent) => {
                                const base64 = uploadEvent.target.result;
                                try {
                                  // Compress to max 800x800 and quality 0.55
                                  const compressed = await compressImage(base64, 800, 800, 0.55);
                                  newImages.push(compressed);
                                } catch (err) {
                                  newImages.push(base64);
                                }
                                loadedCount++;
                                if (loadedCount === files.length) {
                                  setNewArticleForm(prev => ({
                                    ...prev,
                                    images: [...(prev.images || []), ...newImages],
                                    image: prev.image || newImages[0]
                                  }));
                                }
                              };
                              reader.readAsDataURL(file);
                            });
                          }
                        }}
                        style={{ display: 'none' }}
                      />
                      {((newArticleForm.images && newArticleForm.images.length > 0) || newArticleForm.image) && (
                        <button
                          type="button"
                          onClick={() => setNewArticleForm({ ...newArticleForm, image: '', images: [] })}
                          style={{
                            background: 'rgba(250,82,82,0.08)',
                            color: '#fa5252',
                            border: '1px solid rgba(250,82,82,0.2)',
                            borderRadius: '10px',
                            padding: '6px 12px',
                            fontWeight: 'bold',
                            fontSize: '0.75rem',
                            cursor: 'pointer'
                          }}
                        >
                          Hapus Semua Foto
                        </button>
                      )}
                    </div>
                    {newArticleForm.images && newArticleForm.images.length > 0 && (
                      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', marginTop: '10px' }}>
                        {newArticleForm.images.map((img, idx) => (
                          <div key={idx} style={{ position: 'relative', width: '80px', height: '80px', borderRadius: '12px', overflow: 'hidden', border: '1px solid var(--border-color)', background: '#f8f9fa' }}>
                            <img src={img} alt="Preview" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                            <button
                              type="button"
                              onClick={() => {
                                const filtered = newArticleForm.images.filter((_, i) => i !== idx);
                                setNewArticleForm({
                                  ...newArticleForm,
                                  images: filtered,
                                  image: filtered.length > 0 ? filtered[0] : ''
                                });
                              }}
                              style={{
                                position: 'absolute',
                                top: '2px',
                                right: '2px',
                                width: '20px',
                                height: '20px',
                                borderRadius: '50%',
                                background: 'rgba(250,82,82,0.85)',
                                color: 'white',
                                border: 'none',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontSize: '10px',
                                cursor: 'pointer',
                                padding: 0
                              }}
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Form Footer */}
              <div style={{ padding: '20px 40px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--bg-card)' }}>
                <button 
                  onClick={() => setIsWriterModalOpen(false)}
                  style={{ background: 'rgba(0,0,0,0.05)', color: 'var(--text-main)', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer' }}
                >
                  Batal
                </button>
                <button 
                  onClick={handleNewArticleSubmit}
                  style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer', boxShadow: '0 4px 15px rgba(12,166,120,0.2)' }}
                >
                  Kirim ke Admin
                </button>
              </div>
            </div>
          </div>
        )}

          </>
        )}

        {/* COURSE ENROLLMENT MODAL */}
        {isCourseModalOpen && selectedCourse && (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(4px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
            <div className="custom-scrollbar" style={{ background: 'var(--bg-card)', borderRadius: '24px', width: '100%', maxWidth: '500px', maxHeight: '90vh', overflowY: 'auto', overflowX: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
              <div style={{ padding: '24px 30px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-color)', position: 'sticky', top: 0, zIndex: 2 }}>
                <h3 style={{ fontSize: '1.25rem', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <GraduationCap size={20} color="var(--primary)" /> Pendaftaran Kursus
                </h3>
                <button onClick={() => setIsCourseModalOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}>
                  <X size={24} />
                </button>
              </div>
              <div style={{ padding: '30px' }}>
                <div style={{ background: '#e6fcf5', borderRadius: '12px', padding: '16px', marginBottom: '24px', display: 'flex', gap: '16px', alignItems: 'center', border: '1px solid #c3fae8' }}>
                  <img src={selectedCourse.img} alt={selectedCourse.title} style={{ width: '60px', height: '60px', objectFit: 'cover', borderRadius: '8px', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '0.85rem', color: '#0ca678', fontWeight: 'bold', marginBottom: '4px' }}>{selectedCourse.category}</div>
                    <div style={{ fontSize: '1rem', fontWeight: 'bold', color: '#212529', lineHeight: 1.3 }}>{selectedCourse.title}</div>
                  </div>
                </div>

                <form onSubmit={handleSubmitCourse} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Nama Lengkap</label>
                    <input 
                      type="text" 
                      value={courseForm.namaLengkap} 
                      onChange={e => setCourseForm({...courseForm, namaLengkap: e.target.value})}
                      placeholder="Masukkan nama lengkap Anda"
                      required
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)', outline: 'none' }} 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Username BaMbooChat</label>
                    <input 
                      type="text" 
                      value={courseForm.usernameChat} 
                      onChange={e => setCourseForm({...courseForm, usernameChat: e.target.value})}
                      placeholder="Username Anda di aplikasi BaMbooChat"
                      required
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)', outline: 'none' }} 
                    />
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '6px' }}>*Digunakan untuk grup diskusi kelas.</div>
                  </div>
                  <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start', marginTop: '8px' }}>
                    <input 
                      type="checkbox" 
                      id="agreeTnC"
                      checked={courseForm.agreeTnC}
                      onChange={e => setCourseForm({...courseForm, agreeTnC: e.target.checked})}
                      style={{ marginTop: '4px', accentColor: 'var(--primary)' }}
                    />
                    <label htmlFor="agreeTnC" style={{ fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: '1.5', cursor: 'pointer' }}>
                      Saya setuju dengan <a href="#" style={{ color: 'var(--primary)', textDecoration: 'none' }}>Syarat & Ketentuan</a> serta bersedia mengikuti seluruh peraturan di Akademi.
                    </label>
                  </div>

                  <button 
                    type="submit" 
                    style={{ width: '100%', background: 'var(--primary)', color: 'white', border: 'none', padding: '14px', borderRadius: '12px', fontWeight: 'bold', fontSize: '1rem', cursor: 'pointer', marginTop: '10px', boxShadow: '0 4px 15px rgba(12,166,120,0.2)' }}
                  >
                    Daftar Sekarang
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* UPLOAD COURSE MODULE MODAL */}
        {isUploadCourseModalOpen && (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)', zIndex: 99999, overflowY: 'auto' }}>
            <div style={{ minHeight: '100%', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '40px 20px' }}>
              <div style={{ background: 'var(--bg-card)', borderRadius: '24px', width: '100%', maxWidth: '600px', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,0.4)', border: '1px solid var(--border-color)', position: 'relative' }}>

              <div style={{ padding: '24px 30px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-color)', flexShrink: 0 }}>
                <h3 style={{ fontSize: '1.25rem', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <UploadCloud size={20} color="var(--primary)" /> Unggah Modul Kurikulum
                </h3>
                <button onClick={() => setIsUploadCourseModalOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}>
                  <X size={24} />
                </button>
              </div>

              <div style={{ padding: '30px' }}>
                <form id="uploadCourseForm" onSubmit={handleUploadCourseSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Judul Modul <span style={{ color: '#fa5252' }}>*</span></label>
                    <input 
                      type="text" 
                      value={newDynamicCourseForm.title}
                      onChange={e => setNewDynamicCourseForm({...newDynamicCourseForm, title: e.target.value})}
                      placeholder="Masukkan judul modul"
                      required
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)' }} 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Nama Tutor / Pengajar <span style={{ color: '#fa5252' }}>*</span></label>
                    <input 
                      type="text" 
                      value={newDynamicCourseForm.tutor}
                      onChange={e => setNewDynamicCourseForm({...newDynamicCourseForm, tutor: e.target.value})}
                      placeholder="Nama tutor"
                      required
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)' }} 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Username BaMbooChat</label>
                    <input 
                      type="text" 
                      value={newDynamicCourseForm.usernameChat}
                      onChange={e => setNewDynamicCourseForm({...newDynamicCourseForm, usernameChat: e.target.value})}
                      placeholder="Username Anda di aplikasi BaMbooChat"
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)' }} 
                    />
                  </div>
                  
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Cover Modul (Gambar) <span style={{ color: '#fa5252' }}>*</span></label>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <input 
                        type="file" 
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => setNewDynamicCourseForm({...newDynamicCourseForm, cover: ev.target.result});
                            reader.readAsDataURL(file);
                          }
                        }}
                        style={{ display: 'none' }}
                        id="course-cover-upload"
                      />
                      <label htmlFor="course-cover-upload" style={{ background: 'var(--bg-color)', color: 'var(--primary)', border: '1px dashed var(--primary)', padding: '12px 20px', borderRadius: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
                        <UploadCloud size={18} /> Pilih Gambar
                      </label>
                      {newDynamicCourseForm.cover && <span style={{ color: '#12b886', fontSize: '0.9rem', fontWeight: 'bold' }}>✓ Gambar dipilih</span>}
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>File Modul (PDF) <span style={{ color: '#fa5252' }}>*</span></label>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <input 
                        type="file" 
                        accept="application/pdf"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => setNewDynamicCourseForm({...newDynamicCourseForm, pdf: ev.target.result});
                            reader.readAsDataURL(file);
                          }
                        }}
                        style={{ display: 'none' }}
                        id="course-pdf-upload"
                      />
                      <label htmlFor="course-pdf-upload" style={{ background: 'var(--bg-color)', color: 'var(--primary)', border: '1px dashed var(--primary)', padding: '12px 20px', borderRadius: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
                        <FileText size={18} /> Pilih File PDF
                      </label>
                      {newDynamicCourseForm.pdf && <span style={{ color: '#12b886', fontSize: '0.9rem', fontWeight: 'bold' }}>✓ PDF dipilih</span>}
                    </div>
                  </div>
                </form>
              </div>

              <div style={{ padding: '20px 30px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--bg-color)', flexShrink: 0 }}>
                <button 
                  onClick={() => setIsUploadCourseModalOpen(false)}
                  style={{ background: 'transparent', color: 'var(--text-main)', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer' }}
                  disabled={isUploading}
                >
                  Batal
                </button>
                <button 
                  type="submit"
                  form="uploadCourseForm"
                  disabled={isUploading}
                  style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: isUploading ? 'not-allowed' : 'pointer', opacity: isUploading ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  {isUploading ? 'Mengunggah...' : 'Unggah Modul'}
                </button>
              </div>
              </div>
            </div>
          </div>
        )}

        {/* EDIT COURSE MODULE MODAL */}
        {isEditCourseModalOpen && (
          <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)', zIndex: 99999, overflowY: 'auto' }}>
            <div style={{ minHeight: '100%', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '40px 20px' }}>
              <div style={{ background: 'var(--bg-card)', borderRadius: '24px', width: '100%', maxWidth: '600px', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,0.4)', border: '1px solid var(--border-color)', position: 'relative' }}>

              <div style={{ padding: '24px 30px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-color)', flexShrink: 0 }}>
                <h3 style={{ fontSize: '1.25rem', color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Edit3 size={20} color="var(--primary)" /> Edit Modul Kurikulum
                </h3>
                <button onClick={() => setIsEditCourseModalOpen(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '4px' }}>
                  <X size={24} />
                </button>
              </div>

              <div style={{ padding: '30px' }}>
                <form id="editCourseForm" onSubmit={handleEditCourseSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Judul Modul <span style={{ color: '#fa5252' }}>*</span></label>
                    <input 
                      type="text" 
                      value={editDynamicCourseForm.title}
                      onChange={e => setEditDynamicCourseForm({...editDynamicCourseForm, title: e.target.value})}
                      placeholder="Masukkan judul modul"
                      required
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)' }} 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Nama Tutor / Pengajar <span style={{ color: '#fa5252' }}>*</span></label>
                    <input 
                      type="text" 
                      value={editDynamicCourseForm.tutor}
                      onChange={e => setEditDynamicCourseForm({...editDynamicCourseForm, tutor: e.target.value})}
                      placeholder="Nama tutor"
                      required
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)' }} 
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Username BaMbooChat</label>
                    <input 
                      type="text" 
                      value={editDynamicCourseForm.usernameChat}
                      onChange={e => setEditDynamicCourseForm({...editDynamicCourseForm, usernameChat: e.target.value})}
                      placeholder="Username Anda di aplikasi BaMbooChat"
                      style={{ width: '100%', padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-color)', color: 'var(--text-main)' }} 
                    />
                  </div>
                  
                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>Cover Modul (Gambar) <span style={{ color: '#fa5252' }}>*</span></label>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <input 
                        type="file" 
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => setEditDynamicCourseForm({...editDynamicCourseForm, cover: ev.target.result});
                            reader.readAsDataURL(file);
                          }
                        }}
                        style={{ display: 'none' }}
                        id="edit-course-cover-upload"
                      />
                      <label htmlFor="edit-course-cover-upload" style={{ background: 'var(--bg-color)', color: 'var(--primary)', border: '1px dashed var(--primary)', padding: '12px 20px', borderRadius: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
                        <UploadCloud size={18} /> Ganti Gambar
                      </label>
                      {editDynamicCourseForm.cover && <span style={{ color: '#12b886', fontSize: '0.9rem', fontWeight: 'bold' }}>✓ Gambar {editDynamicCourseForm.cover.startsWith('data:image') ? 'dipilih' : 'lama'}</span>}
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.9rem', color: 'var(--text-main)', fontWeight: 'bold', marginBottom: '8px' }}>File Modul (PDF) <span style={{ color: '#fa5252' }}>*</span></label>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <input 
                        type="file" 
                        accept="application/pdf"
                        onChange={(e) => {
                          const file = e.target.files[0];
                          if (file) {
                            const reader = new FileReader();
                            reader.onload = (ev) => setEditDynamicCourseForm({...editDynamicCourseForm, pdf: ev.target.result});
                            reader.readAsDataURL(file);
                          }
                        }}
                        style={{ display: 'none' }}
                        id="edit-course-pdf-upload"
                      />
                      <label htmlFor="edit-course-pdf-upload" style={{ background: 'var(--bg-color)', color: 'var(--primary)', border: '1px dashed var(--primary)', padding: '12px 20px', borderRadius: '12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 'bold' }}>
                        <FileText size={18} /> Ganti PDF
                      </label>
                      {editDynamicCourseForm.pdf && <span style={{ color: '#12b886', fontSize: '0.9rem', fontWeight: 'bold' }}>✓ PDF {editDynamicCourseForm.pdf.startsWith('data:application') ? 'dipilih' : 'lama'}</span>}
                    </div>
                  </div>
                </form>
              </div>

              <div style={{ padding: '20px 30px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px', background: 'var(--bg-color)', flexShrink: 0 }}>
                <button 
                  onClick={() => setIsEditCourseModalOpen(false)}
                  style={{ background: 'transparent', color: 'var(--text-main)', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: 'pointer' }}
                  disabled={isUploading}
                >
                  Batal
                </button>
                <button 
                  type="submit"
                  form="editCourseForm"
                  disabled={isUploading}
                  style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '12px', fontWeight: 'bold', cursor: isUploading ? 'not-allowed' : 'pointer', opacity: isUploading ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: '8px' }}
                >
                  {isUploading ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
              </div>
            </div>
          </div>
        )}

        <ShareModal 
          isOpen={shareModalData.isOpen} 
          onClose={() => setShareModalData(prev => ({ ...prev, isOpen: false }))} 
          shareUrl={shareModalData.url} 
          shareTitle={shareModalData.title} 
        />
      </div>
    </div>
  );
};

export default AcademyPage;
