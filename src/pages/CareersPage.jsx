import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Briefcase, Leaf, GraduationCap, Target, ArrowRight, Zap, MapPin, 
  Clock, Coins, ChevronRight, MessageSquare, X, Send, Users, 
  TrendingUp, Award, DollarSign, Activity, Search,
  Upload, Plus, FileText, Building2, UserCheck, Wrench, MessageCircle, Eye, Layout
} from 'lucide-react';
import BackButton from '../components/BackButton';
import { db } from '../firebase/config';
import { collection, addDoc, serverTimestamp, deleteDoc, doc, updateDoc } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useCareerJobPosts, useCareerDemandPosts } from '../hooks/useFirestoreQueries';
import { getPublicProductionOrigin } from '../utils/shareUrl';

const CareersPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  
  const { data: dbJobPosts = [] } = useCareerJobPosts('verified');
  const { data: dbDemandPosts = [] } = useCareerDemandPosts('verified');
  
  const [isVisible, setIsVisible] = useState(false);
  const [activeBountyTab, setActiveBountyTab] = useState('New');
  const [selectedDemand, setSelectedDemand] = useState(null);
  const [showAiChat, setShowAiChat] = useState(false);
  const [aiMessages, setAiMessages] = useState([
    { role: 'bot', text: 'Halo! Saya BambuAI. Ada yang bisa saya bantu terkait karir di ekosistem Sabumi?' }
  ]);
  const [aiInput, setAiInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Upload modal states
  const [showUploadJob, setShowUploadJob] = useState(false);
  const [showUploadDemand, setShowUploadDemand] = useState(false);
  const [jobForm, setJobForm] = useState({
    title: '', department: '', location: '', type: 'Full-time',
    salaryMin: '', salaryMax: '', description: '', requirements: '',
    contactName: '', contactEmail: '', contactWa: '', bambooChat: ''
  });
  const [demandForm, setDemandForm] = useState({
    title: '', category: 'Tenaga Kerja', expertise: '', location: '',
    quantity: '', duration: '', budgetRange: '', description: '',
    qualifications: '', contactName: '', contactEmail: '', contactWa: '', bambooChat: '',
    projectLink: '', documentPdf: ''
  });
  const [jobSubmitted, setJobSubmitted] = useState(false);
  const [demandSubmitted, setDemandSubmitted] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  const [editingDemandId, setEditingDemandId] = useState(null);

  const handleJobSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingJobId) {
        await updateDoc(doc(db, 'career_job_posts', editingJobId), {
          ...jobForm,
          salary: `IDR ${jobForm.salaryMin} - ${jobForm.salaryMax}`
        });
        alert('Lowongan berhasil diperbarui!');
      } else {
        const jobRef = await addDoc(collection(db, 'career_job_posts'), {
          ...jobForm,
          salary: `IDR ${jobForm.salaryMin} - ${jobForm.salaryMax}`,
          status: 'pending',
          submittedBy: user?.id || 'guest',
          submittedByName: user?.username || 'Guest',
          createdAt: serverTimestamp()
        });
        if (user?.id) {
          import('../services/bamboonomic/bamboonomicService').then(({ submitBamboonomicEvent }) =>
            submitBamboonomicEvent({
              activityType: 'ACT11',
              sourceModule: 'Careers',
              sourceRecordId: jobRef.id,
              eventPayload: { title: jobForm.title, kind: 'job' }
            })
          ).catch(() => {});
        }
      }
      setJobSubmitted(true);
      setTimeout(() => {
        setJobSubmitted(false);
        setShowUploadJob(false);
        setEditingJobId(null);
        setJobForm({ title: '', department: '', location: '', type: 'Full-time', salaryMin: '', salaryMax: '', description: '', requirements: '', contactName: '', contactEmail: '', contactWa: '', bambooChat: '' });
      }, 2000);
    } catch (err) {
      console.error('Error submitting job:', err);
      alert('Gagal mengirim lowongan. Silakan coba lagi.');
    }
  };

  const handleDemandSubmit = async (e) => {
    e.preventDefault();
    try {
      if (editingDemandId) {
        await updateDoc(doc(db, 'career_demand_posts', editingDemandId), demandForm);
        alert('Kebutuhan berhasil diperbarui!');
      } else {
        const demandRef = await addDoc(collection(db, 'career_demand_posts'), {
          ...demandForm,
          status: 'pending',
          submittedBy: user?.id || 'guest',
          submittedByName: user?.username || 'Guest',
          createdAt: serverTimestamp()
        });
        if (user?.id) {
          import('../services/bamboonomic/bamboonomicService').then(({ submitBamboonomicEvent }) =>
            submitBamboonomicEvent({
              activityType: 'ACT11',
              sourceModule: 'Careers',
              sourceRecordId: demandRef.id,
              eventPayload: { title: demandForm.title, kind: 'demand' }
            })
          ).catch(() => {});
        }
      }
      setDemandSubmitted(true);
      setTimeout(() => {
        setDemandSubmitted(false);
        setShowUploadDemand(false);
        setEditingDemandId(null);
        setDemandForm({ title: '', category: 'Tenaga Kerja', expertise: '', location: '', quantity: '', duration: '', budgetRange: '', description: '', qualifications: '', contactName: '', contactEmail: '', contactWa: '', bambooChat: '', projectLink: '', documentPdf: '' });
      }, 2000);
    } catch (err) {
      console.error('Error submitting demand:', err);
      alert('Gagal mengirim kebutuhan. Silakan coba lagi.');
    }
  };

  const handleDeletePost = async (id, collectionName) => {
    if (!window.confirm('Yakin ingin menghapus postingan ini?')) return;
    try {
      await deleteDoc(doc(db, collectionName, id));
      alert('Postingan berhasil dihapus. Refresh halaman untuk melihat perubahan.');
    } catch (err) {
      console.error('Error deleting post:', err);
      alert('Gagal menghapus postingan.');
    }
  };

  const handleEditJob = (job) => {
    setJobForm({
      title: job.title || '',
      department: job.department || '',
      location: job.location || '',
      type: job.type || 'Full-time',
      salaryMin: job.salary ? job.salary.split(' - ')[0]?.replace('IDR ', '') : '',
      salaryMax: job.salary ? job.salary.split(' - ')[1] : '',
      description: job.description || '',
      requirements: job.requirements || '',
      contactName: job.contactName || '',
      contactEmail: job.contactEmail || '',
      contactWa: job.contactWa || '',
      bambooChat: job.bambooChat || ''
    });
    setEditingJobId(job.id);
    setShowUploadJob(true);
  };

  const handleEditDemand = (demand) => {
    setDemandForm({
      title: demand.title || '',
      category: demand.demandType || 'Tenaga Kerja',
      expertise: demand.details?.reqs || '',
      location: demand.location || '',
      quantity: demand.quantity || '',
      duration: demand.duration || '',
      budgetRange: demand.budgetRange || '',
      description: demand.description || demand.details?.reqs || '',
      qualifications: demand.qualifications || demand.details?.specs?.join('\n') || '',
      contactName: demand.contactName || '',
      contactEmail: demand.contactEmail || '',
      contactWa: demand.contactWa || '',
      bambooChat: demand.bambooChat || '',
      projectLink: demand.projectLink || '',
      documentPdf: demand.documentPdf || ''
    });
    setEditingDemandId(demand.id);
    setShowUploadDemand(true);
  };

  const handleJobClick = async (job) => {
    try {
      if (!job.id.startsWith('JOB-')) {
        await updateDoc(doc(db, 'career_job_posts', job.id), { clicks: (job.clicks || 0) + 1 });
      }
    } catch (e) {}
    navigate('/bambunusa/join-farmer');
  };

  const handleDemandClick = async (demand) => {
    try {
      if (!demand.id.startsWith('DMD-')) {
        await updateDoc(doc(db, 'career_demand_posts', demand.id), { clicks: (demand.clicks || 0) + 1 });
      }
    } catch (e) {}
    if (demand.projectLink) {
      window.open(demand.projectLink, '_blank');
    } else if (demand.documentPdf) {
      window.open(demand.documentPdf, '_blank');
    } else {
      setSelectedDemand(demand);
    }
  };

  useEffect(() => {
    setIsVisible(true);
  }, []);

  const jobOpenings = [
    {
      id: 'JOB-001',
      title: "Senior Smart Contract Developer",
      department: "Web3 Engineering",
      location: "Remote / Jakarta",
      type: "Full-time",
      salary: "IDR 30M - 50M",
      findersFee: "500 BMC",
      icon: <Zap size={24} color="#f59f00" />,
      color: "#f59f00"
    },
    {
      id: 'JOB-002',
      title: "Ahli Agronomi Spesialis Bambu",
      department: "Plantation & R&D",
      location: "Kasepuhan Cibarani, Banten",
      type: "Full-time",
      salary: "IDR 15M - 25M",
      findersFee: "200 BMC",
      icon: <Leaf size={24} color="#0ca678" />,
      color: "#0ca678"
    },
    {
      id: 'JOB-003',
      title: "Legal & Compliance Web3",
      department: "Legal & Operations",
      location: "Tangerang Selatan",
      type: "Full-time",
      salary: "IDR 20M - 35M",
      findersFee: "300 BMC",
      icon: <Briefcase size={24} color="#3b82f6" />,
      color: "#3b82f6"
    }
  ];

  const allJobOpenings = [
    ...jobOpenings,
    ...dbJobPosts.map(post => ({
      id: post.id,
      title: post.title,
      department: post.department,
      location: post.location,
      type: post.type,
      salary: post.salary,
      findersFee: "TBD",
      icon: <Briefcase size={24} color="#0ca678" />,
      color: "#0ca678",
      description: post.description,
      requirements: post.requirements,
      contactName: post.contactName,
      contactEmail: post.contactEmail,
      contactWa: post.contactWa,
      bambooChat: post.bambooChat,
      submittedBy: post.submittedBy,
      createdAt: post.createdAt,
      clicks: post.clicks || 0
    }))
  ];

  const bounties = [
    { id: 'BTY-01', title: "Terjemahkan Whitepaper ke Bahasa Jepang", reward: "500 BMC", difficulty: "Medium", tag: "Translation", category: "New", value: 500 },
    { id: 'BTY-02', title: "Desain Infografis Ekosistem bambuNUSA", reward: "250 BMC", difficulty: "Easy", tag: "Design", category: "Top", value: 250 },
    { id: 'BTY-03', title: "Audit Kontrak Cerdas Vesting V2", reward: "2,000 BMC", difficulty: "Hard", tag: "Security", category: "Value", value: 2000 },
    { id: 'BTY-04', title: "Tulis Artikel Medium tentang Skema Karbon", reward: "150 BMC", difficulty: "Easy", tag: "Content", category: "New", value: 150 }
  ];

  const filteredBounties = bounties.filter(b => {
    if (activeBountyTab === 'New') return b.category === 'New' || b.category === 'Top';
    if (activeBountyTab === 'Top') return b.category === 'Top' || b.category === 'Value';
    if (activeBountyTab === 'Value') return b.value >= 500;
    return true;
  });

  const demandBoard = [
    {
      id: 'DMD-001',
      title: "Pembangunan Villa Bambu Ekologis 10 Unit",
      location: "Ubud, Bali",
      demandType: "Konstruksi & Arsitektur",
      funding: "Terkonfirmasi (150K USDT)",
      status: "Mencari Tim Pelaksana",
      icon: <Target size={24} color="#e03131" />,
      color: "#e03131",
      details: null
    },
    {
      id: 'DMD-002',
      title: "Pengadaan 50,000 Bibit Bambu Betung",
      location: "Jawa Barat",
      demandType: "Suplai Material",
      funding: "Terkonfirmasi (PO Aktif)",
      status: "Mencari Petani/Koperasi",
      icon: <Leaf size={24} color="#0ca678" />,
      color: "#0ca678",
      details: null
    },
    {
      id: 'DMD-003',
      title: "Suplai Bambu untuk Rangka Layangan ke India",
      location: "Pengumpulan (WA: 08174139994)",
      demandType: "Ekspor Material",
      funding: "PO Aktif ($2.8 / Bundle)",
      status: "Mencari Suplier",
      icon: <Target size={24} color="#f59f00" />,
      color: "#f59f00",
      details: {
        reqs: "1 sampai 2 Kontainer 20ft / 40ft per bulan (1000 - 1100 bundle).",
        price: "$ 2.8 / bundle (Harga terima di lokasi pengumpulan).",
        specs: [
          "Ukuran 40 inci (102 cm) : 10 belahan - Tanpa simpul",
          "Ukuran 34 inci (86-87 cm) : 10 belahan - Tanpa simpul",
          "Ukuran 36 inci (92 cm) : 10 belahan - Tanpa simpul",
          "Ketebalan: 8 - 10 mm",
          "Diameter: 9 cm untuk setiap belahan",
          "Toleransi tertentu dapat digunakan",
          "Berbagai jenis bambu masuk asalkan sesuai ukuran",
          "Kondisi: Treatment anti hama bubuk, kering (Kadar air 8-14%)",
          "Packaging: Diikat tali bambu, 1 bundle = 100 bilah / 50 batang sesuai ukuran masing-masing spek"
        ],
        images: [
          "gambar/demandmarket/bl.jpeg",
          "gambar/demandmarket/bl1.jpeg",
          "gambar/demandmarket/bl3.jpeg",
          "gambar/demandmarket/bl4.jpeg",
          "gambar/demandmarket/bl5.jpeg",
          "gambar/demandmarket/bl6.jpeg",
          "gambar/demandmarket/bl7.jpeg",
          "gambar/demandmarket/bl8.jpeg",
          "gambar/demandmarket/bl9.jpeg"
        ]
      }
    },
    {
      id: 'DMD-004',
      title: "Rumah Modular Bambu 4m x 6m",
      location: "Workshop (WA: 08174139994)",
      demandType: "Konstruksi & Arsitektur",
      funding: "Rp 70.000.000 / Unit",
      status: "Mencari Vendor",
      icon: <Target size={24} color="#e03131" />,
      color: "#e03131",
      details: {
        reqs: "Kebutuhan saat ini: 1 Unit Rumah Modular.",
        price: "Rp 70.000.000 (Harga jadi di lokasi workshop/pabrik vendor).",
        specs: [
          "Bahan: Bambu laminasi dari berbagai jenis bambu.",
          "Ukuran Bangunan: 4 meter x 6 meter.",
          "Desain: Mengikuti gambar acuan terlampir.",
          "Fleksibilitas: Jika vendor memiliki desain alternatif yang lebih efisien, sangat diperbolehkan untuk diajukan."
        ],
        images: [],
        pdf: "gambar/demandmarket/rumahmodular/rmb.pdf"
      }
    },
    {
      id: 'DMD-005',
      title: "Komponen Huntap RISHAM T36 (6.000 Unit)",
      location: "Sumatera Barat & Aceh (WA: 08174139994)",
      demandType: "Manufaktur Massal",
      funding: "Mega Proyek (Terkonfirmasi)",
      status: "Mencari Suplier Pabrikasi",
      icon: <Target size={24} color="#3b82f6" />,
      color: "#3b82f6",
      details: {
        reqs: "Kebutuhan Bertahap: 1 Unit Sample -> 250 Unit Rumah Contoh -> 5.750 Unit Pembangunan Massal (Total 6.000 Unit).",
        price: "Dinding: Rp 270.000/m² (1 unit = 67 m²). Kusen Pintu Jendela: Rp 3.500.000/set (Harga di workshop vendor).",
        specs: [
          "Peruntukan: Hunian Tetap (Huntap) RISHAM Type 36 untuk Korban Bencana Alam di Sumatera.",
          "Komponen Dibutuhkan: Dinding, Kusen, Pintu, dan Jendela.",
          "Bahan Material: Bambu laminasi dari berbagai jenis bambu.",
          "Desain Acuan: Telah tersedia (File PDF terlampir).",
          "Fleksibilitas: Jika vendor memiliki alternatif gambar dinding, kusen, pintu, atau jendela lain yang lebih efisien, sangat diperbolehkan untuk diajukan."
        ],
        images: [],
        pdf: "gambar/demandmarket/risham/risham.pdf"
      }
    }
  ];

  const allDemandBoard = [
    ...demandBoard,
    ...dbDemandPosts.map(post => ({
      id: post.id,
      title: post.title,
      location: post.location,
      demandType: post.category,
      funding: post.budgetRange || "Negosiasi",
      status: "Mencari Tim",
      icon: <Target size={24} color="#e03131" />,
      color: "#e03131",
      details: {
        price: post.budgetRange || "Negosiasi",
        reqs: post.description,
        specs: post.qualifications ? post.qualifications.split('\n') : []
      },
      projectLink: post.projectLink,
      documentPdf: post.documentPdf,
      contactName: post.contactName,
      contactEmail: post.contactEmail,
      contactWa: post.contactWa,
      bambooChat: post.bambooChat,
      submittedBy: post.submittedBy,
      createdAt: post.createdAt,
      clicks: post.clicks || 0
    }))
  ];

  const getSortTime = (item) => {
    if (!item.createdAt) return 0;
    return item.createdAt.toDate ? item.createdAt.toDate().getTime() : new Date(item.createdAt).getTime();
  };

  const filteredJobs = allJobOpenings
    .filter(job => 
      job.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
      job.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
      job.department.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .sort((a, b) => getSortTime(b) - getSortTime(a));

  const filteredDemand = allDemandBoard
    .filter(demand => 
      demand.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
      demand.location.toLowerCase().includes(searchQuery.toLowerCase()) ||
      demand.demandType.toLowerCase().includes(searchQuery.toLowerCase())
    )
    .sort((a, b) => getSortTime(b) - getSortTime(a));

  const tickerItems = [
    "User @mukoddas baru saja menerima 500 BMC untuk Audit Kontrak",
    "Posisi 'Smart Contract Dev' memiliki pendaftar baru dari 5 negara",
    "Total Payout Bounty bulan ini mencapai 12,500 BMC",
    "Koperasi Tani Cibarani membuka 10 slot Mitra Lapangan baru",
    "Pendaftaran Magang batch Mei 2026 kini dibuka!"
  ];

  return (
    <div className="careers-page-wrapper">
      
      {/* 1. ACTIVITY TICKER - NORMAL FLOW */}
      <div className="activity-ticker">
        <div style={{ display: 'inline-block', animation: 'ticker 30s linear infinite' }}>
          {tickerItems.concat(tickerItems).map((item, i) => (
            <span key={i} style={{ margin: '0 40px', fontSize: '0.85rem', fontWeight: 'bold', fontFamily: 'monospace' }}>
              <Activity size={14} style={{ display: 'inline', marginBottom: '-2px', marginRight: '8px' }} />
              {item}
            </span>
          ))}
        </div>
      </div>

      <div className="container">
        
        {/* HEADER */}
        <div className="careers-header-section">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'rgba(12, 166, 120, 0.1)', color: 'var(--primary)', padding: '8px 20px', borderRadius: '30px', fontSize: '0.9rem', fontWeight: 'bold', marginBottom: '24px' }}>
            <Briefcase size={18} /> Karir & Peluang Terbuka
          </div>
          <h1 className="careers-main-title">
            Bangun Masa Depan <span style={{ color: 'var(--primary)', position: 'relative', display: 'inline-block' }}>
              Desentralisasi Hijau
              <svg className="title-underline" viewBox="0 0 300 20" fill="none">
                <path d="M5 15Q150 5 295 15" stroke="var(--primary)" strokeWidth="4" strokeLinecap="round" />
              </svg>
            </span>
          </h1>
          <p className="careers-main-desc">
            Bergabunglah dengan ekosistem yang menggabungkan ekonomi riil, restorasi ekologi, dan transparansi Web3. Kami tidak hanya mencari pekerja, kami mencari pembangun peradaban baru.
          </p>

          {/* 2. LIVE STATS DASHBOARD */}
          <div className="live-stats-dashboard">
            <div style={{ textAlign: 'center' }}>
              <div className="stat-number">24</div>
              <div className="stat-label">Active Jobs</div>
            </div>
            <div className="stat-divider"></div>
            <div style={{ textAlign: 'center' }}>
              <div className="stat-number">1,250+</div>
              <div className="stat-label">Contributors</div>
            </div>
            <div className="stat-divider"></div>
            <div style={{ textAlign: 'center' }}>
              <div className="stat-number">450k</div>
              <div className="stat-label">BMC Payouts</div>
            </div>
          </div>
        </div>

        {/* 4 PILAR PELUANG */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '30px', marginBottom: '80px' }}>
          {[
            { id: 'profesional', title: "Tim Profesional", icon: <Briefcase size={32} color="#3b82f6" />, color: "#3b82f6", desc: "Bergabung sebagai tim inti (Full-time) di bidang rekayasa Web3, Agronomi, atau Legalitas.", link: "#profesional", action: "Lihat Posisi" },
            { id: 'mitra', title: "Mitra Lapangan", icon: <Leaf size={32} color="var(--primary)" />, color: "var(--primary)", desc: "Menjadi Petani pengelola lahan atau Validator data di lapangan dengan insentif berbasis hasil.", link: "/bambunusa/join-farmer", action: "Daftar Mitra" },
            { id: 'akademik', title: "Riset & Magang", icon: <GraduationCap size={32} color="#845ef7" />, color: "#845ef7", desc: "Jalur riset skripsi/tesis khusus mahasiswa tingkat akhir dari kampus mitra global.", link: "#akademik", action: "Info Program" },
            { id: 'bounty', title: "Web3 Bounties", icon: <Target size={32} color="#f59f00" />, color: "#f59f00", desc: "Kerjakan misi lepas (bounty) dari mana saja dan dapatkan reward token BMC.", link: "#bounty", action: "Lihat Misi" }
          ].map((card) => (
            <div key={card.id} className="premium-card" style={{ background: 'var(--bg-card)', padding: '40px', borderRadius: '32px', border: '1px solid var(--border-color)', transition: 'all 0.3s cubic-bezier(0.16, 1, 0.3, 1)', position: 'relative' }}>
              <div style={{ background: `${card.color}10`, width: '70px', height: '70px', borderRadius: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '24px' }}>
                {card.icon}
              </div>
              <h3 style={{ fontSize: '1.5rem', fontWeight: '800', marginBottom: '16px', color: 'var(--text-main)' }}>{card.title}</h3>
              <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', lineHeight: '1.6', marginBottom: '30px' }}>{card.desc}</p>
              <button 
                onClick={() => card.link.startsWith('#') ? document.getElementById(card.link.substring(1))?.scrollIntoView({ behavior: 'smooth' }) : navigate(card.link)}
                style={{ background: card.color, color: 'white', border: 'none', padding: '12px 24px', borderRadius: '16px', fontWeight: 'bold', fontSize: '0.9rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {card.action} <ArrowRight size={16} />
              </button>
            </div>
          ))}
        </div>

        {/* SECTION: PROFESIONAL */}
        <div id="profesional" className="profesional-section">
          <div className="section-header-flex">
            <div>
              <h2 style={{ fontSize: '2.5rem', fontWeight: '900', color: 'var(--text-main)', marginBottom: '12px' }}>Open Positions</h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>Bergabunglah membangun fondasi ekosistem triliunan rupiah.</p>
            </div>
            <div className="section-header-actions">
               <button onClick={() => { setEditingJobId(null); setJobForm({ title: '', department: '', location: '', type: 'Full-time', salaryMin: '', salaryMax: '', description: '', requirements: '', contactName: '', contactEmail: '', contactWa: '', bambooChat: '' }); setShowUploadJob(true); }} className="upload-btn-primary">
                 <Plus size={16} /> Upload Lowongan
               </button>
               <div style={{ background: 'rgba(12, 166, 120, 0.1)', color: 'var(--primary)', padding: '10px 20px', borderRadius: '30px', fontWeight: 'bold', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                 <Users size={16} /> Community Hires
               </div>
               <button style={{ background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', padding: '10px 25px', borderRadius: '30px', fontWeight: 'bold', cursor: 'pointer' }}>Lihat Departemen</button>
            </div>
          </div>

          <div style={{ position: 'relative', marginBottom: '30px' }}>
            <Search size={20} style={{ position: 'absolute', left: '20px', top: '18px', color: '#adb5bd' }} />
            <input 
              type="text" 
              placeholder="Cari pekerjaan atau proyek (Contoh: Web3, Bali, Konstruksi)..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ width: '100%', padding: '18px 20px 18px 50px', borderRadius: '20px', border: '1px solid var(--border-color)', fontSize: '1rem', boxSizing: 'border-box', boxShadow: '0 4px 15px rgba(0,0,0,0.02)', background: 'var(--bg-secondary)', color: 'var(--text-main)' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {filteredJobs.length > 0 ? filteredJobs.map((job) => (
              <div key={job.id} className="job-row">
                <div className="job-info-group">
                  <div className="job-icon-container" style={{ background: `${job.color}15` }}>
                    {job.icon}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)', margin: 0 }}>{job.title}</h3>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>#{job.id}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '15px', color: 'var(--text-muted)', fontSize: '0.9rem', flexWrap: 'wrap', marginTop: '8px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><MapPin size={16} /> {job.location}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Clock size={16} /> {job.createdAt ? new Date(job.createdAt.toDate ? job.createdAt.toDate() : job.createdAt).toLocaleDateString() : 'Baru saja'}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--primary)' }}><Eye size={16} /> {job.clicks || 0} Dilihat</span>
                    </div>
                  </div>
                </div>
                
                <div className="job-actions-group">
                  <div className="job-salary">
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold', textTransform: 'uppercase' }}>Kompensasi</div>
                    <div style={{ fontWeight: '900', color: 'var(--text-main)', fontSize: '1.1rem' }}>{job.salary}</div>
                  </div>
                  
                  <div style={{ textAlign: 'center', background: 'rgba(245, 159, 0, 0.05)', padding: '10px 20px', borderRadius: '15px', border: '1px solid rgba(245, 159, 0, 0.1)' }}>
                    <div style={{ fontSize: '0.7rem', color: '#f59f00', fontWeight: 'bold' }}>FINDER'S FEE</div>
                    <div style={{ fontWeight: '900', color: '#f59f00' }}>{job.findersFee}</div>
                  </div>

                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button 
                      onClick={() => handleJobClick(job)}
                      style={{ background: 'var(--primary)', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '16px', fontWeight: 'bold', cursor: 'pointer' }}>Lamar</button>
                    <button 
                      onClick={() => {
                        navigator.clipboard.writeText(`${getPublicProductionOrigin()}/#/careers?job=${job.id}`);
                        alert('Link lowongan berhasil disalin! Bagikan ke teman Anda untuk mendapatkan Finder\'s Fee.');
                      }}
                      style={{ background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', width: '45px', height: '45px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} title="Refer a Friend">
                      <Users size={20} />
                    </button>
                    {(user?.id === job.submittedBy || user?.username === 'admin_yayasan' || user?.username === 'sultanbantam' || user?.role === 'admin_yayasan' || user?.isAdmin || user?.email === 'sultanbantam@gmail.com') && (
                      <>
                        <button onClick={() => handleEditJob(job)} style={{ background: 'transparent', color: '#1c7ed6', border: '1px solid #1c7ed6', width: '45px', height: '45px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} title="Edit">
                          <Wrench size={18} />
                        </button>
                        <button onClick={() => handleDeletePost(job.id, 'career_job_posts')} style={{ background: 'transparent', color: '#fa5252', border: '1px solid #fa5252', width: '45px', height: '45px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} title="Hapus">
                          <X size={18} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )) : (
              <div style={{ padding: '40px', textAlign: 'center', color: '#888', background: '#f8f9fa', borderRadius: '24px' }}>
                Tidak ada lowongan pekerjaan yang cocok dengan pencarian "{searchQuery}"
              </div>
            )}
          </div>
        </div>

        {/* SECTION: DEMAND BOARD */}
        <div id="demand" className="profesional-section" style={{ background: 'var(--bg-card)', borderColor: '#e0313120' }}>
          <div className="section-header-flex">
            <div>
              <h2 style={{ fontSize: '2.5rem', fontWeight: '900', color: 'var(--text-main)', marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Target color="#e03131" size={36} /> Demand Market
              </h2>
              <p style={{ color: 'var(--text-muted)', fontSize: '1.1rem' }}>Peluang proyek yang sudah memiliki konfirmasi pendanaan (PO/Funding Ready).</p>
            </div>
            <div className="section-header-actions">
               <button onClick={() => { setEditingDemandId(null); setDemandForm({ title: '', category: 'Tenaga Kerja', expertise: '', location: '', quantity: '', duration: '', budgetRange: '', description: '', qualifications: '', contactName: '', contactEmail: '', contactWa: '', bambooChat: '', projectLink: '', documentPdf: '' }); setShowUploadDemand(true); }} className="upload-btn-secondary">
                 <Upload size={16} /> Upload Kebutuhan
               </button>
               <div style={{ background: 'rgba(224, 49, 49, 0.1)', color: '#e03131', padding: '10px 20px', borderRadius: '30px', fontWeight: 'bold', fontSize: '0.85rem' }}>
                 High Priority
               </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {filteredDemand.length > 0 ? filteredDemand.map((demand) => (
              <div key={demand.id} className="job-row" style={{ borderColor: `${demand.color}30` }}>
                <div className="job-info-group">
                  <div className="job-icon-container" style={{ background: `${demand.color}15` }}>
                    {demand.icon}
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '1.4rem', fontWeight: '800', color: 'var(--text-main)', margin: 0 }}>{demand.title}</h3>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', fontFamily: 'monospace' }}>#{demand.id}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '15px', color: 'var(--text-muted)', fontSize: '0.9rem', flexWrap: 'wrap', marginTop: '8px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><MapPin size={16} /> {demand.location}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#0ca678', fontWeight: 'bold' }}><DollarSign size={16} /> {demand.funding}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Clock size={16} /> {demand.createdAt ? new Date(demand.createdAt.toDate ? demand.createdAt.toDate() : demand.createdAt).toLocaleDateString() : 'Baru saja'}</span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: 'var(--primary)' }}><Eye size={16} /> {demand.clicks || 0} Dilihat</span>
                    </div>
                  </div>
                </div>
                
                <div className="job-actions-group">
                  <div className="job-salary">
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold', textTransform: 'uppercase' }}>Kategori</div>
                    <div style={{ fontWeight: '900', color: 'var(--text-main)', fontSize: '1.1rem' }}>{demand.demandType}</div>
                  </div>
                  
                  <div style={{ textAlign: 'center', background: 'rgba(224, 49, 49, 0.05)', padding: '10px 20px', borderRadius: '15px', border: '1px solid rgba(224, 49, 49, 0.1)' }}>
                    <div style={{ fontSize: '0.7rem', color: '#ff6b6b', fontWeight: 'bold' }}>STATUS</div>
                    <div style={{ fontWeight: '900', color: '#ff6b6b' }}>{demand.status}</div>
                  </div>

                  <div style={{ display: 'flex', gap: '10px' }}>
                    <button onClick={() => handleDemandClick(demand)} style={{ background: demand.color, color: 'white', border: 'none', padding: '12px 24px', borderRadius: '16px', fontWeight: 'bold', cursor: 'pointer' }}>
                      {demand.details || demand.projectLink || demand.documentPdf || demand.description ? 'Detail Proyek' : 'Apply Proyek'}
                    </button>
                    {(user?.id === demand.submittedBy || user?.username === 'admin_yayasan' || user?.username === 'sultanbantam' || user?.role === 'admin_yayasan' || user?.isAdmin || user?.email === 'sultanbantam@gmail.com') && (
                      <>
                        <button onClick={() => handleEditDemand(demand)} style={{ background: 'transparent', color: '#1c7ed6', border: '1px solid #1c7ed6', padding: '12px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} title="Edit">
                          <Wrench size={18} />
                        </button>
                        <button onClick={() => handleDeletePost(demand.id, 'career_demand_posts')} style={{ background: 'transparent', color: '#fa5252', border: '1px solid #fa5252', padding: '12px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }} title="Hapus">
                          <X size={18} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )) : (
              <div style={{ padding: '40px', textAlign: 'center', color: '#888', background: '#f8f9fa', borderRadius: '24px' }}>
                Tidak ada permintaan pasar yang cocok dengan "{searchQuery}"
              </div>
            )}
          </div>
        </div>

        {/* SECTION: WEB3 BOUNTY */}
        <div id="bounty" className="bounty-section">
          <div style={{ position: 'absolute', top: '-100px', left: '-100px', width: '400px', height: '400px', background: 'radial-gradient(circle, var(--primary) 0%, transparent 70%)', opacity: 0.1 }}></div>
          
          <div style={{ position: 'relative', zIndex: 1 }}>
            <div className="section-header-flex" style={{ marginBottom: '50px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                  <div style={{ background: 'rgba(255,255,255,0.1)', padding: '12px', borderRadius: '16px' }}><Target size={28} /></div>
                  <h2 style={{ fontSize: 'clamp(2rem, 5vw, 3rem)', fontWeight: '900', margin: 0, letterSpacing: '-1px' }}>Bounty Board</h2>
                </div>
                <p style={{ fontSize: '1.15rem', color: '#aaa', maxWidth: '600px', lineHeight: '1.6' }}>
                  Ekosistem Permissionless. Kerjakan misi, serahkan Proof of Work, dan klaim BMC Anda.
                </p>
              </div>
              
              <div style={{ background: 'rgba(255,255,255,0.05)', padding: '6px', borderRadius: '20px', display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {['New', 'Top', 'Value'].map(tab => (
                  <button 
                    key={tab}
                    onClick={() => setActiveBountyTab(tab)}
                    style={{ 
                      padding: '10px 24px', borderRadius: '16px', border: 'none', 
                      background: activeBountyTab === tab ? 'white' : 'transparent',
                      color: activeBountyTab === tab ? '#1a1a1a' : '#aaa',
                      fontWeight: 'bold', cursor: 'pointer', transition: '0.2s',
                      flex: 1, minWidth: '80px'
                    }}>
                    {tab}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px' }}>
              {filteredBounties.map((bounty) => (
                <div key={bounty.id} className="bounty-card" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', padding: '32px', borderRadius: '28px', backdropFilter: 'blur(20px)', transition: 'all 0.3s' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '20px' }}>
                    <span style={{ color: '#0ca678', fontFamily: 'monospace', fontSize: '0.8rem', fontWeight: 'bold' }}>{bounty.id}</span>
                    <span style={{ color: bounty.difficulty === 'Hard' ? '#ff6b6b' : bounty.difficulty === 'Medium' ? '#fcc419' : '#51cf66', fontSize: '0.75rem', fontWeight: 'bold', textTransform: 'uppercase' }}>{bounty.difficulty}</span>
                  </div>
                  <h3 style={{ fontSize: '1.3rem', fontWeight: '800', marginBottom: '24px', lineHeight: '1.4' }}>{bounty.title}</h3>
                  
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '24px' }}>
                    <div>
                      <div style={{ fontSize: '0.75rem', color: '#666', fontWeight: 'bold' }}>REWARD</div>
                      <div style={{ fontSize: '1.6rem', fontWeight: '900', color: '#ffd43b', fontFamily: 'monospace' }}>{bounty.reward}</div>
                    </div>
                    <button style={{ background: 'white', color: '#1a1a1a', border: 'none', padding: '12px 24px', borderRadius: '16px', fontWeight: '900', fontSize: '0.9rem', cursor: 'pointer' }}>Claim Mission</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* MODAL DETAIL DEMAND */}
        {selectedDemand && (
          <div style={{ position: 'fixed', top: 0, left: 0, width: '100%', height: '100%', background: 'rgba(0,0,0,0.85)', zIndex: 60000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', backdropFilter: 'blur(5px)' }}>
            <div className="glass animate-scale-in" style={{ width: '100%', maxWidth: '900px', maxHeight: '90vh', background: 'var(--bg-primary)', borderRadius: '30px', overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: window.innerWidth < 768 ? 'column' : 'row' }}>
              <button onClick={() => setSelectedDemand(null)} style={{ position: 'absolute', top: '20px', right: '20px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: 'none', borderRadius: '50%', padding: '8px', cursor: 'pointer', zIndex: 10 }}><X size={24} /></button>
              
              <div style={{ flex: 1, height: window.innerWidth < 768 ? '300px' : 'auto', background: 'var(--bg-secondary)', overflowY: 'auto', padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px', justifyContent: 'center' }}>
                {selectedDemand.details?.images && selectedDemand.details.images?.length > 0 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                    {selectedDemand.details.images.map((img, idx) => (
                      <a key={idx} href={img} target="_blank" rel="noopener noreferrer">
                        <img src={img} alt={`Detail ${idx}`} style={{ width: '100%', height: '150px', objectFit: 'cover', borderRadius: '12px', cursor: 'zoom-in', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }} />
                      </a>
                    ))}
                  </div>
                ) : (
                  (!selectedDemand.documentPdf && !selectedDemand.details?.pdf && !selectedDemand.projectLink) && (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', opacity: 0.5, color: 'var(--text-muted)' }}>
                       <Layout size={64} style={{ marginBottom: '16px' }} />
                       <p style={{ textAlign: 'center', fontSize: '0.9rem' }}>Tidak ada lampiran dokumen atau gambar untuk kebutuhan ini.</p>
                    </div>
                  )
                )}
                {(selectedDemand.documentPdf || selectedDemand.details?.pdf) && (
                  <div style={{ background: 'var(--bg-primary)', padding: '20px', borderRadius: '16px', textAlign: 'center', border: '1px dashed var(--border-color)' }}>
                    <div style={{ fontSize: '3rem', marginBottom: '10px' }}>📄</div>
                    <div style={{ fontWeight: 'bold', marginBottom: '5px', color: 'var(--text-main)' }}>Dokumen Desain Acuan Tersedia</div>
                    <a href={selectedDemand.documentPdf || selectedDemand.details?.pdf} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', background: selectedDemand.color, color: 'white', textDecoration: 'none', padding: '10px 20px', borderRadius: '12px', fontWeight: 'bold', fontSize: '0.9rem' }}>
                      Buka Dokumen PDF
                    </a>
                  </div>
                )}
                {selectedDemand.projectLink && (
                  <div style={{ background: 'var(--bg-primary)', padding: '20px', borderRadius: '16px' }}>
                    <div style={{ fontWeight: 'bold', marginBottom: '5px', color: 'var(--text-main)' }}>Link Proyek</div>
                    <a href={selectedDemand.projectLink} target="_blank" rel="noopener noreferrer" style={{ wordBreak: 'break-all', color: 'var(--primary)' }}>{selectedDemand.projectLink}</a>
                  </div>
                )}
              </div>

              <div style={{ flex: 1.2, padding: '40px', overflowY: 'auto', color: 'var(--text-main)' }}>
                <div style={{ fontSize: '0.85rem', color: selectedDemand.color, fontWeight: 'bold', marginBottom: '8px' }}>{selectedDemand.demandType}</div>
                <h2 style={{ fontSize: '1.8rem', margin: '0 0 16px 0', lineHeight: 1.3 }}>{selectedDemand.title}</h2>
                
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px', marginBottom: '24px' }}>
                  <div style={{ background: 'var(--bg-secondary)', padding: '15px', borderRadius: '15px' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>LOKASI</div>
                    <div style={{ fontWeight: 'bold', color: 'var(--text-main)' }}>{selectedDemand.location}</div>
                  </div>
                  <div style={{ background: 'rgba(245, 159, 0, 0.05)', padding: '15px', borderRadius: '15px' }}>
                    <div style={{ fontSize: '0.75rem', color: selectedDemand.color, fontWeight: 'bold' }}>ANGGARAN / HARGA</div>
                    <div style={{ fontWeight: 'bold', color: selectedDemand.color }}>{selectedDemand.details?.price || selectedDemand.funding}</div>
                  </div>
                </div>

                <div style={{ marginBottom: '24px' }}>
                  <h4 style={{ marginBottom: '8px', color: 'var(--text-main)' }}>Deskripsi Kebutuhan</h4>
                  <p style={{ color: 'var(--text-main)', background: 'var(--bg-secondary)', padding: '12px', borderRadius: '10px', fontSize: '0.95rem', whiteSpace: 'pre-wrap' }}>{selectedDemand.details?.reqs || selectedDemand.description}</p>
                </div>

                {selectedDemand.details?.specs?.length > 0 && (
                  <div style={{ marginBottom: '30px' }}>
                    <h4 style={{ marginBottom: '12px', color: 'var(--text-main)' }}>Spesifikasi Teknis</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {selectedDemand.details.specs.map((spec, i) => (
                        <div key={i} style={{ fontSize: '0.85rem', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', color: 'var(--text-main)', padding: '10px 12px', borderRadius: '8px', display: 'flex', gap: '10px' }}>
                          <span style={{ color: selectedDemand.color }}>•</span> {spec}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <button onClick={() => { alert('Mengarahkan ke Chat WA...'); window.open(`https://wa.me/${selectedDemand.contactWa || '628174139994'}`, '_blank'); }} style={{ width: '100%', padding: '16px', borderRadius: '15px', background: selectedDemand.color, color: 'white', border: 'none', fontWeight: 'bold', fontSize: '1rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '10px' }}>
                  Hubungi Pemasang
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: UPLOAD LOWONGAN KERJA */}
        {showUploadJob && (
          <div className="upload-modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowUploadJob(false)}>
            <div className="upload-modal animate-scale-in">
              <button onClick={() => setShowUploadJob(false)} className="upload-modal-close"><X size={22} /></button>
              
              {jobSubmitted ? (
                <div className="upload-success-state">
                  <div className="upload-success-icon">✅</div>
                  <h2>Lowongan Berhasil Dikirim!</h2>
                  <p>Tim kami akan mereview dan mempublikasikan lowongan Anda dalam 1x24 jam.</p>
                </div>
              ) : (
                <>
                  <div className="upload-modal-header">
                    <div className="upload-modal-icon" style={{ background: 'rgba(12, 166, 120, 0.1)' }}>
                      <Briefcase size={28} color="var(--primary)" />
                    </div>
                    <div>
                      <h2 className="upload-modal-title">Upload Lowongan Kerja</h2>
                      <p className="upload-modal-subtitle">Pasang lowongan kerja Anda di ekosistem BambooChain</p>
                    </div>
                  </div>

                  <form onSubmit={handleJobSubmit} className="upload-form">
                    <div className="upload-form-grid">
                      <div className="upload-form-group upload-form-full">
                        <label><FileText size={14} /> Judul Posisi *</label>
                        <input type="text" required placeholder="Contoh: Senior Smart Contract Developer" value={jobForm.title} onChange={e => setJobForm({...jobForm, title: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Building2 size={14} /> Departemen *</label>
                        <input type="text" required placeholder="Contoh: Web3 Engineering" value={jobForm.department} onChange={e => setJobForm({...jobForm, department: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><MapPin size={14} /> Lokasi *</label>
                        <input type="text" required placeholder="Contoh: Remote / Jakarta" value={jobForm.location} onChange={e => setJobForm({...jobForm, location: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Clock size={14} /> Tipe Pekerjaan</label>
                        <select value={jobForm.type} onChange={e => setJobForm({...jobForm, type: e.target.value})}>
                          <option>Full-time</option>
                          <option>Part-time</option>
                          <option>Contract</option>
                          <option>Freelance</option>
                          <option>Magang</option>
                        </select>
                      </div>
                      <div className="upload-form-group">
                        <label><DollarSign size={14} /> Range Gaji (IDR)</label>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <input type="text" placeholder="Min (cth: 15M)" value={jobForm.salaryMin} onChange={e => setJobForm({...jobForm, salaryMin: e.target.value})} />
                          <input type="text" placeholder="Max (cth: 30M)" value={jobForm.salaryMax} onChange={e => setJobForm({...jobForm, salaryMax: e.target.value})} />
                        </div>
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label>Deskripsi Pekerjaan *</label>
                        <textarea required rows={4} placeholder="Jelaskan tanggung jawab dan lingkup kerja..." value={jobForm.description} onChange={e => setJobForm({...jobForm, description: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label>Persyaratan & Kualifikasi</label>
                        <textarea rows={3} placeholder="Satu persyaratan per baris..." value={jobForm.requirements} onChange={e => setJobForm({...jobForm, requirements: e.target.value})} />
                      </div>

                      <div className="upload-form-divider" />

                      <div className="upload-form-group">
                        <label><UserCheck size={14} /> Nama Kontak *</label>
                        <input type="text" required placeholder="Nama penanggung jawab" value={jobForm.contactName} onChange={e => setJobForm({...jobForm, contactName: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Send size={14} /> Email Kontak *</label>
                        <input type="email" required placeholder="email@company.com" value={jobForm.contactEmail} onChange={e => setJobForm({...jobForm, contactEmail: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label>WhatsApp (opsional)</label>
                        <input type="text" placeholder="08xxxxxxxxxx" value={jobForm.contactWa} onChange={e => setJobForm({...jobForm, contactWa: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label><MessageCircle size={14} /> Nickname BambooChat (opsional)</label>
                        <input type="text" placeholder="Nickname Anda di BambooChat" value={jobForm.bambooChat} onChange={e => setJobForm({...jobForm, bambooChat: e.target.value})} />
                      </div>
                    </div>

                    <button type="submit" className="upload-submit-btn" style={{ background: 'var(--primary)' }}>
                      <Upload size={18} /> Kirim Lowongan
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

        {/* MODAL: UPLOAD KEBUTUHAN TENAGA KERJA / AHLI */}
        {showUploadDemand && (
          <div className="upload-modal-overlay" onClick={(e) => e.target === e.currentTarget && setShowUploadDemand(false)}>
            <div className="upload-modal animate-scale-in">
              <button onClick={() => setShowUploadDemand(false)} className="upload-modal-close"><X size={22} /></button>
              
              {demandSubmitted ? (
                <div className="upload-success-state">
                  <div className="upload-success-icon">✅</div>
                  <h2>Kebutuhan Berhasil Dikirim!</h2>
                  <p>Tim kami akan mereview dan menampilkan permintaan Anda di Demand Market.</p>
                </div>
              ) : (
                <>
                  <div className="upload-modal-header">
                    <div className="upload-modal-icon" style={{ background: 'rgba(224, 49, 49, 0.1)' }}>
                      <Wrench size={28} color="#e03131" />
                    </div>
                    <div>
                      <h2 className="upload-modal-title">Upload Kebutuhan Tenaga Kerja & Ahli</h2>
                      <p className="upload-modal-subtitle">Publikasikan kebutuhan tenaga kerja atau tenaga ahli proyek Anda</p>
                    </div>
                  </div>

                  <form onSubmit={handleDemandSubmit} className="upload-form">
                    <div className="upload-form-grid">
                      <div className="upload-form-group upload-form-full">
                        <label><FileText size={14} /> Judul Kebutuhan *</label>
                        <input type="text" required placeholder="Contoh: Tukang Kayu Spesialis Bambu Laminasi" value={demandForm.title} onChange={e => setDemandForm({...demandForm, title: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Target size={14} /> Kategori *</label>
                        <select value={demandForm.category} onChange={e => setDemandForm({...demandForm, category: e.target.value})}>
                          <option>Tenaga Kerja</option>
                          <option>Tenaga Ahli</option>
                          <option>Konsultan</option>
                          <option>Kontraktor</option>
                          <option>Tim Proyek</option>
                        </select>
                      </div>
                      <div className="upload-form-group">
                        <label><Award size={14} /> Bidang Keahlian *</label>
                        <input type="text" required placeholder="Contoh: Arsitektur Bambu, Agronomi" value={demandForm.expertise} onChange={e => setDemandForm({...demandForm, expertise: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><MapPin size={14} /> Lokasi Penempatan *</label>
                        <input type="text" required placeholder="Contoh: Ubud, Bali" value={demandForm.location} onChange={e => setDemandForm({...demandForm, location: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Users size={14} /> Jumlah Dibutuhkan</label>
                        <input type="text" placeholder="Contoh: 5 orang" value={demandForm.quantity} onChange={e => setDemandForm({...demandForm, quantity: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Clock size={14} /> Durasi Proyek</label>
                        <input type="text" placeholder="Contoh: 6 bulan" value={demandForm.duration} onChange={e => setDemandForm({...demandForm, duration: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><DollarSign size={14} /> Range Budget</label>
                        <input type="text" placeholder="Contoh: Rp 50M - 100M" value={demandForm.budgetRange} onChange={e => setDemandForm({...demandForm, budgetRange: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label>Deskripsi Kebutuhan *</label>
                        <textarea required rows={4} placeholder="Jelaskan detail proyek, lingkup kerja, dan ekspektasi..." value={demandForm.description} onChange={e => setDemandForm({...demandForm, description: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label>Kualifikasi yang Dibutuhkan</label>
                        <textarea rows={3} placeholder="Pengalaman, sertifikasi, kompetensi yang dibutuhkan..." value={demandForm.qualifications} onChange={e => setDemandForm({...demandForm, qualifications: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label>Link Proyek / Referensi (opsional)</label>
                        <input type="text" placeholder="https://..." value={demandForm.projectLink} onChange={e => setDemandForm({...demandForm, projectLink: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label>Link File / Dokumen PDF (opsional)</label>
                        <input type="text" placeholder="https://..." value={demandForm.documentPdf} onChange={e => setDemandForm({...demandForm, documentPdf: e.target.value})} />
                      </div>

                      <div className="upload-form-divider" />

                      <div className="upload-form-group">
                        <label><UserCheck size={14} /> Nama Kontak *</label>
                        <input type="text" required placeholder="Nama penanggung jawab" value={demandForm.contactName} onChange={e => setDemandForm({...demandForm, contactName: e.target.value})} />
                      </div>
                      <div className="upload-form-group">
                        <label><Send size={14} /> Email Kontak *</label>
                        <input type="email" required placeholder="email@company.com" value={demandForm.contactEmail} onChange={e => setDemandForm({...demandForm, contactEmail: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label>WhatsApp (opsional)</label>
                        <input type="text" placeholder="08xxxxxxxxxx" value={demandForm.contactWa} onChange={e => setDemandForm({...demandForm, contactWa: e.target.value})} />
                      </div>
                      <div className="upload-form-group upload-form-full">
                        <label><MessageCircle size={14} /> Nickname BambooChat (opsional)</label>
                        <input type="text" placeholder="Nickname Anda di BambooChat" value={demandForm.bambooChat} onChange={e => setDemandForm({...demandForm, bambooChat: e.target.value})} />
                      </div>
                    </div>

                    <button type="submit" className="upload-submit-btn" style={{ background: '#e03131' }}>
                      <Upload size={18} /> Kirim Kebutuhan
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        )}

      </div>

      {/* 5. FLOATING BAMBUAI ASSISTANT - POSITIONED TO THE LEFT TO AVOID OVERLAP */}
      <div style={{ position: 'fixed', bottom: '110px', left: '30px', zIndex: 11000 }}>
        {!showAiChat ? (
          <button 
            onClick={() => setShowAiChat(true)}
            style={{ 
              width: '70px', height: '70px', borderRadius: '50%', background: 'var(--primary)', color: 'white', 
              border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
              boxShadow: '0 10px 30px rgba(12,166,120,0.4)', transition: 'all 0.3s'
            }}
            onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.1)'}
            onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
          >
            <MessageSquare size={30} />
            <div style={{ position: 'absolute', top: '-5px', right: '-5px', background: '#ff6b6b', color: 'white', width: '24px', height: '24px', borderRadius: '50%', fontSize: '0.7rem', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 'bold', border: '3px solid #fdfdfd' }}>1</div>
          </button>
        ) : (
          <div style={{ width: '380px', height: '500px', background: 'white', borderRadius: '32px', boxShadow: '0 30px 60px rgba(0,0,0,0.15)', display: 'flex', flexDirection: 'column', overflow: 'hidden', animation: 'slideUpChat 0.4s cubic-bezier(0.16, 1, 0.3, 1)' }}>
            <div style={{ background: 'var(--primary)', color: 'white', padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>🎋</div>
                <div>
                  <div style={{ fontWeight: 'bold' }}>BambuAI Assistant</div>
                  <div style={{ fontSize: '0.7rem', opacity: 0.8 }}>Online • Karir & Peluang</div>
                </div>
              </div>
              <button onClick={() => setShowAiChat(false)} style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer' }}><X size={20} /></button>
            </div>
            
            <div style={{ flex: 1, padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '15px' }}>
              {aiMessages.map((msg, i) => (
                <div key={i} style={{ 
                  alignSelf: msg.role === 'bot' ? 'flex-start' : 'flex-end',
                  background: msg.role === 'bot' ? '#f1f3f5' : 'var(--primary)',
                  color: msg.role === 'bot' ? '#1a1a1a' : 'white',
                  padding: '12px 16px', borderRadius: '18px', borderBottomLeftRadius: msg.role === 'bot' ? '4px' : '18px',
                  borderBottomRightRadius: msg.role === 'user' ? '4px' : '18px',
                  maxWidth: '85%', fontSize: '0.9rem', lineHeight: '1.5'
                }}>
                  {msg.text}
                </div>
              ))}
            </div>

            <div style={{ padding: '20px', borderTop: '1px solid #f1f3f5', display: 'flex', gap: '10px' }}>
              <input 
                type="text" 
                value={aiInput}
                onChange={e => setAiInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSendAi()}
                placeholder="Tanya tentang karir..." 
                style={{ flex: 1, padding: '12px 18px', borderRadius: '15px', border: '1px solid #eee', background: '#f8f9fa', outline: 'none' }}
              />
              <button onClick={handleSendAi} style={{ background: 'var(--primary)', color: 'white', border: 'none', width: '46px', height: '46px', borderRadius: '15px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                <Send size={18} />
              </button>
            </div>
          </div>
        )}
      </div>

      <style>{`
        .careers-page-wrapper {
          padding-top: 150px;
          padding-bottom: 100px;
          min-height: 100vh;
          background: var(--bg-color);
          color: var(--text-main);
        }
        .activity-ticker {
          background: #1a1a1a;
          color: #0ca678;
          padding: 12px 0;
          overflow: hidden;
          white-space: nowrap;
          width: 100%;
          border-bottom: 1px solid #333;
          margin-bottom: 40px;
        }
        .careers-header-section {
          text-align: center;
          margin-bottom: 60px;
          animation: fadeInUp 0.8s ease-out;
        }
        .careers-main-title {
          font-size: clamp(2.5rem, 6vw, 4rem);
          font-weight: 900;
          color: var(--text-main);
          margin-bottom: 20px;
          line-height: 1.1;
          letter-spacing: -1px;
        }
        .title-underline {
          position: absolute;
          bottom: -10px;
          left: 0;
          width: 100%;
        }
        .careers-main-desc {
          font-size: clamp(1rem, 3vw, 1.25rem);
          color: #666;
          max-width: 800px;
          margin: 30px auto;
          line-height: 1.6;
          padding: 0 15px;
        }
        .live-stats-dashboard {
          display: flex;
          justify-content: center;
          gap: 40px;
          margin-top: 40px;
          flex-wrap: wrap;
        }
        .stat-number {
          font-size: clamp(1.8rem, 5vw, 2.5rem);
          font-weight: 900;
          color: var(--primary);
        }
        .stat-label {
          font-size: 0.85rem;
          font-weight: bold;
          color: #999;
          text-transform: uppercase;
        }
        .stat-divider {
          width: 1px;
          background: #eee;
        }
        
        /* Sections */
        .profesional-section {
          background: var(--bg-card);
          border-radius: 40px;
          padding: 60px;
          border: 1px solid var(--border-color);
          margin-bottom: 80px;
          box-shadow: 0 30px 60px rgba(0,0,0,0.02);
        }
        .bounty-section {
          background: #1a1a1a;
          border-radius: 40px;
          padding: 60px;
          color: white;
          position: relative;
          overflow: hidden;
        }
        .section-header-flex {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          margin-bottom: 50px;
          gap: 20px;
          flex-wrap: wrap;
        }
        .section-header-actions {
          display: flex;
          gap: 12px;
          flex-wrap: wrap;
        }
        
        /* Job Rows */
        .job-row {
          padding: 30px;
          border: 1px solid var(--border-color);
          border-radius: 24px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: var(--bg-secondary);
          transition: all 0.3s;
          flex-wrap: wrap;
          gap: 20px;
        }
        .job-info-group {
          display: flex;
          gap: 25px;
          align-items: center;
          flex-wrap: wrap;
        }
        .job-icon-container {
          width: 64px;
          height: 64px;
          border-radius: 20px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .job-actions-group {
          display: flex;
          align-items: center;
          gap: 30px;
          flex-wrap: wrap;
          width: 100%;
          justify-content: flex-start;
        }

        @media (min-width: 768px) {
          .job-actions-group {
            width: auto;
            justify-content: flex-end;
          }
        }

        @media (max-width: 768px) {
          .careers-page-wrapper {
             padding-top: 90px; /* Reduced for mobile navbar */
          }
          .activity-ticker {
             margin-bottom: 20px;
          }
          .live-stats-dashboard {
             gap: 20px;
          }
          .stat-divider {
             display: none;
          }
          .profesional-section, .bounty-section {
             padding: 30px 20px;
             border-radius: 24px;
          }
          .job-row {
             padding: 20px;
             flex-direction: column;
             align-items: flex-start;
          }
          .job-info-group {
             gap: 15px;
          }
          .job-actions-group {
             gap: 15px;
             margin-top: 10px;
             padding-top: 20px;
             border-top: 1px dashed #eee;
          }
          .job-salary {
             text-align: left !important;
          }
        }

        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(30px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes ticker {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        @keyframes slideUpChat {
          from { opacity: 0; transform: translateY(100px) scale(0.9); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .premium-card:hover {
          transform: translateY(-10px);
          box-shadow: 0 30px 60px rgba(12,166,120,0.1);
          border-color: var(--primary);
        }
        .job-row:hover {
          border-color: var(--primary) !important;
          transform: scale(1.01);
          box-shadow: 0 10px 30px rgba(0,0,0,0.1);
        }
         .bounty-card:hover {
           background: rgba(255,255,255,0.06) !important;
           border-color: var(--primary) !important;
           transform: translateY(-5px);
         }

         /* Upload Buttons */
         .upload-btn-primary {
           background: linear-gradient(135deg, var(--primary), #0ca678);
           color: white;
           border: none;
           padding: 12px 24px;
           border-radius: 30px;
           font-weight: bold;
           font-size: 0.85rem;
           cursor: pointer;
           display: flex;
           align-items: center;
           gap: 8px;
           transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
           box-shadow: 0 4px 15px rgba(12, 166, 120, 0.3);
         }
         .upload-btn-primary:hover {
           transform: translateY(-2px) scale(1.05);
           box-shadow: 0 8px 25px rgba(12, 166, 120, 0.4);
         }
         .upload-btn-secondary {
           background: linear-gradient(135deg, #e03131, #c92a2a);
           color: white;
           border: none;
           padding: 12px 24px;
           border-radius: 30px;
           font-weight: bold;
           font-size: 0.85rem;
           cursor: pointer;
           display: flex;
           align-items: center;
           gap: 8px;
           transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
           box-shadow: 0 4px 15px rgba(224, 49, 49, 0.3);
         }
         .upload-btn-secondary:hover {
           transform: translateY(-2px) scale(1.05);
           box-shadow: 0 8px 25px rgba(224, 49, 49, 0.4);
         }

         /* Upload Modal */
         .upload-modal-overlay {
           position: fixed;
           top: 0; left: 0; width: 100%; height: 100%;
           background: rgba(0,0,0,0.7);
           backdrop-filter: blur(8px);
           z-index: 70000;
           display: flex;
           align-items: center;
           justify-content: center;
           padding: 20px;
         }
         .upload-modal {
           width: 100%;
           max-width: 720px;
           max-height: 90vh;
           background: white;
           border-radius: 32px;
           overflow-y: auto;
           position: relative;
           padding: 48px;
           box-shadow: 0 40px 80px rgba(0,0,0,0.25);
         }
         .upload-modal-close {
           position: absolute;
           top: 20px; right: 20px;
           background: #f1f3f5;
           border: none;
           border-radius: 50%;
           width: 44px; height: 44px;
           display: flex;
           align-items: center;
           justify-content: center;
           cursor: pointer;
           transition: all 0.2s;
           color: #495057;
         }
         .upload-modal-close:hover {
           background: #e9ecef;
           transform: rotate(90deg);
         }
         .upload-modal-header {
           display: flex;
           align-items: center;
           gap: 20px;
           margin-bottom: 36px;
           padding-bottom: 24px;
           border-bottom: 1px solid #f1f3f5;
         }
         .upload-modal-icon {
           width: 64px; height: 64px;
           border-radius: 20px;
           display: flex;
           align-items: center;
           justify-content: center;
           flex-shrink: 0;
         }
         .upload-modal-title {
           font-size: 1.6rem;
           font-weight: 900;
           color: #1a1a1a;
           margin: 0 0 4px 0;
           line-height: 1.2;
         }
         .upload-modal-subtitle {
           color: #888;
           font-size: 0.95rem;
           margin: 0;
         }

         /* Upload Form */
         .upload-form-grid {
           display: grid;
           grid-template-columns: 1fr 1fr;
           gap: 20px;
           margin-bottom: 32px;
         }
         .upload-form-full {
           grid-column: 1 / -1;
         }
         .upload-form-group label {
           display: flex;
           align-items: center;
           gap: 6px;
           font-size: 0.85rem;
           font-weight: 700;
           color: #495057;
           margin-bottom: 8px;
         }
         .upload-form-group input,
         .upload-form-group textarea,
         .upload-form-group select {
           width: 100%;
           padding: 14px 16px;
           border-radius: 14px;
           border: 1.5px solid #dee2e6;
           font-size: 0.95rem;
           background: #f8f9fa;
           transition: all 0.2s;
           outline: none;
           box-sizing: border-box;
           font-family: inherit;
           color: #1a1a1a;
         }
         .upload-form-group input:focus,
         .upload-form-group textarea:focus,
         .upload-form-group select:focus {
           border-color: var(--primary);
           background: white;
           box-shadow: 0 0 0 4px rgba(12, 166, 120, 0.1);
         }
         .upload-form-group textarea {
           resize: vertical;
           min-height: 80px;
         }
         .upload-form-divider {
           grid-column: 1 / -1;
           height: 1px;
           background: linear-gradient(to right, transparent, #dee2e6, transparent);
           margin: 4px 0;
         }
         .upload-submit-btn {
           width: 100%;
           padding: 18px;
           border-radius: 20px;
           border: none;
           color: white;
           font-weight: 900;
           font-size: 1.05rem;
           cursor: pointer;
           display: flex;
           align-items: center;
           justify-content: center;
           gap: 10px;
           transition: all 0.3s;
           box-shadow: 0 8px 25px rgba(0,0,0,0.15);
         }
         .upload-submit-btn:hover {
           transform: translateY(-2px);
           box-shadow: 0 12px 35px rgba(0,0,0,0.2);
         }

         /* Upload Success State */
         .upload-success-state {
           text-align: center;
           padding: 60px 20px;
         }
         .upload-success-icon {
           font-size: 4rem;
           margin-bottom: 20px;
           animation: bounceIn 0.6s ease;
         }
         .upload-success-state h2 {
           font-size: 1.8rem;
           font-weight: 900;
           color: #1a1a1a;
           margin-bottom: 12px;
         }
         .upload-success-state p {
           color: #888;
           font-size: 1.05rem;
           max-width: 400px;
           margin: 0 auto;
           line-height: 1.6;
         }

         @keyframes bounceIn {
           0% { transform: scale(0); opacity: 0; }
           50% { transform: scale(1.2); }
           100% { transform: scale(1); opacity: 1; }
         }
         @keyframes animate-scale-in {
           from { opacity: 0; transform: scale(0.9) translateY(20px); }
           to { opacity: 1; transform: scale(1) translateY(0); }
         }
         .animate-scale-in {
           animation: animate-scale-in 0.4s cubic-bezier(0.16, 1, 0.3, 1);
         }

         @media (max-width: 768px) {
           .upload-modal {
             padding: 30px 20px;
             border-radius: 24px;
             max-height: 95vh;
           }
           .upload-form-grid {
             grid-template-columns: 1fr;
           }
           .upload-modal-header {
             flex-direction: column;
             align-items: flex-start;
             gap: 12px;
           }
           .upload-modal-title {
             font-size: 1.3rem;
           }
           .upload-btn-primary,
           .upload-btn-secondary {
             padding: 10px 16px;
             font-size: 0.8rem;
           }
         }
       `}</style>
    </div>
  );
};

export default CareersPage;
