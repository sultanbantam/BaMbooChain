import React, { useState } from 'react';
import {
  Award, Share2, GraduationCap, Clock, Copy, Check, Gift,
  TrendingUp, CheckCircle2, Sparkles, Megaphone, Users, BookOpen,
  PlayCircle, ShieldCheck
} from 'lucide-react';
import {
  SOCIAL_SHARE_PLATFORMS,
  SIMULTANEOUS_SHARE_SLOTS,
  AFFILIATE_TIERS,
  AFFILIATE_SHAREABLE_FEATURES,
  AFFILIATE_REWARDS_CATALOG,
  BANGUNIN_ACADEMY_MODULES
} from '../../data/banguninData';
import { getStoredAffiliateState, saveAffiliateState } from './PromoAccessGate';

const ACADEMY_STORAGE_KEY = 'bangunin_academy_v1';

const formatRupiah = (val) => {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(val);
};

export default function BangunInAcademyAffiliate() {
  const [subTab, setSubTab] = useState('affiliate'); // 'affiliate' | 'academy'
  const [affState, setAffState] = useState(() => getStoredAffiliateState());
  const [copiedRef, setCopiedRef] = useState(false);
  const [savedSocialAlert, setSavedSocialAlert] = useState(false);

  // Academy State
  const [completedModules, setCompletedModules] = useState(() => {
    try {
      const raw = localStorage.getItem(ACADEMY_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [activeQuizModuleId, setActiveQuizModuleId] = useState(null);
  const [selectedQuizAnswer, setSelectedQuizAnswer] = useState(null);

  const updateAffiliate = (updater) => {
    setAffState(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      saveAffiliateState(next);
      return next;
    });
  };

  const currentTier = [...AFFILIATE_TIERS]
    .reverse()
    .find(t => (affState.points || 0) >= t.minPoints) || AFFILIATE_TIERS[0];

  const referralUrl = `https://www.bamboochain.id/#/bangunin?ref=${affState.referralCode}`;

  const handleCopyReferral = () => {
    navigator.clipboard?.writeText(referralUrl);
    setCopiedRef(true);
    setTimeout(() => setCopiedRef(false), 2000);
  };

  const handleSaveSocialSchedule = (e) => {
    e.preventDefault();
    saveAffiliateState(affState);
    setSavedSocialAlert(true);
    setTimeout(() => setSavedSocialAlert(false), 2500);
  };

  const handleShareFeature = (feature) => {
    const text = `${feature.caption} Daftar gratis via link mitra saya: ${referralUrl}`;
    const activePlatforms = Object.keys(affState.activeSocials || {}).filter(k => affState.activeSocials[k]?.trim());
    const slotLabel = SIMULTANEOUS_SHARE_SLOTS.find(s => s.id === affState.simultaneousSlot)?.label || affState.customShareTime || 'Serentak';

    // Launch WhatsApp share window as primary simultaneous trigger
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');

    updateAffiliate(prev => ({
      ...prev,
      points: (prev.points || 0) + feature.points,
      totalShares: (prev.totalShares || 0) + 1,
      estimatedIncentiveRp: (prev.estimatedIncentiveRp || 0) + feature.incentiveRp,
      shareHistory: [
        {
          id: `sh-${Date.now()}`,
          featureTitle: feature.title,
          platforms: activePlatforms.length ? activePlatforms : ['whatsapp'],
          scheduledAt: slotLabel,
          pointsEarned: feature.points,
          timestamp: new Date().toLocaleString('id-ID')
        },
        ...(prev.shareHistory || [])
      ]
    }));
  };

  const handleRedeemReward = (reward) => {
    if ((affState.points || 0) < reward.costPoints) {
      alert(`Poin Anda (${affState.points}) belum cukup. Butuh ${reward.costPoints} Poin.`);
      return;
    }
    updateAffiliate(prev => ({
      ...prev,
      points: prev.points - reward.costPoints,
      redeemedRewards: [
        { id: `red-${Date.now()}`, title: reward.title, costPoints: reward.costPoints, redeemedAt: new Date().toLocaleDateString('id-ID') },
        ...(prev.redeemedRewards || [])
      ]
    }));
    alert(`🎉 Berhasil menukar ${reward.costPoints} Poin dengan "${reward.title}"!`);
  };

  const handleSubmitQuiz = (mod) => {
    if (selectedQuizAnswer === null) return;
    if (selectedQuizAnswer !== mod.correctOptionIndex) {
      alert('Jawaban kurang tepat, silakan pelajari ringkasan materi dan coba lagi.');
      return;
    }
    if (!completedModules.includes(mod.id)) {
      const nextCompleted = [...completedModules, mod.id];
      setCompletedModules(nextCompleted);
      try {
        localStorage.setItem(ACADEMY_STORAGE_KEY, JSON.stringify(nextCompleted));
      } catch {
        // ignore
      }
      updateAffiliate(prev => ({
        ...prev,
        points: (prev.points || 0) + mod.pointsReward,
        shareHistory: [
          {
            id: `acad-${Date.now()}`,
            featureTitle: `Lulus Modul Akademi: ${mod.title}`,
            platforms: ['Akademi ToT'],
            scheduledAt: 'Selesai',
            pointsEarned: mod.pointsReward,
            timestamp: new Date().toLocaleString('id-ID')
          },
          ...(prev.shareHistory || [])
        ]
      }));
      alert(`🎓 Selamat! Anda lulus modul "${mod.title}" dan memperoleh +${mod.pointsReward} Poin!`);
    }
    setActiveQuizModuleId(null);
    setSelectedQuizAnswer(null);
  };

  const isToTCertified = completedModules.includes('acad-04') || completedModules.length >= 3;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Top Sub-Navigation */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
        gap: '12px',
        background: 'var(--bg-card)',
        padding: '10px',
        borderRadius: '18px',
        border: '1px solid var(--border-color)'
      }}>
        <button
          onClick={() => setSubTab('affiliate')}
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            border: 'none',
            background: subTab === 'affiliate' ? 'linear-gradient(135deg, #005BAA, #004080)' : 'transparent',
            color: subTab === 'affiliate' ? '#fff' : 'var(--text-main)',
            fontWeight: 'bold',
            fontSize: '0.92rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          <Megaphone size={18} /> Affiliate, Poin Reward & Share Serentak
        </button>

        <button
          onClick={() => setSubTab('academy')}
          style={{
            padding: '14px 18px',
            borderRadius: '14px',
            border: 'none',
            background: subTab === 'academy' ? 'linear-gradient(135deg, #0ca678, #087f5b)' : 'transparent',
            color: subTab === 'academy' ? '#fff' : 'var(--text-main)',
            fontWeight: 'bold',
            fontSize: '0.92rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          <GraduationCap size={18} /> Akademi Sales Properti & Trainer for Trainer (ToT)
        </button>
      </div>

      {/* ══════════════════════════════════════════════════════
          TAB 1: AFFILIATE, POIN REWARD & SHARE SERENTAK
         ══════════════════════════════════════════════════════ */}
      {subTab === 'affiliate' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* KPI Affiliate Banner */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '14px'
          }}>
            <div style={{ background: 'var(--bg-card)', padding: '18px', borderRadius: '18px', border: '1px solid var(--border-color)' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>TOTAL POIN AFFILIATE</span>
              <div style={{ fontSize: '1.7rem', fontWeight: '900', color: '#005BAA', marginTop: '4px' }}>{affState.points || 0} Pts</div>
              <span style={{ fontSize: '0.75rem', color: currentTier.badgeColor, fontWeight: 'bold' }}>Tier: {currentTier.name} (+{currentTier.bonusCommissionPct}%)</span>
            </div>

            <div style={{ background: 'var(--bg-card)', padding: '18px', borderRadius: '18px', border: '1px solid var(--border-color)' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>ESTIMASI INSENTIF PROMOSI</span>
              <div style={{ fontSize: '1.7rem', fontWeight: '900', color: '#0ca678', marginTop: '4px' }}>{formatRupiah(affState.estimatedIncentiveRp || 0)}</div>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Dari {affState.totalShares || 0}x Share Fitur Terverifikasi</span>
            </div>

            <div style={{ background: 'var(--bg-card)', padding: '18px', borderRadius: '18px', border: '1px solid var(--border-color)' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>LINK AFFILIATE PRIBADI</span>
              <div style={{ fontSize: '0.9rem', fontWeight: '800', color: 'var(--text-main)', margin: '6px 0 8px', wordBreak: 'break-all' }}>
                Kode: <span style={{ color: '#005BAA' }}>{affState.referralCode}</span>
              </div>
              <button
                onClick={handleCopyReferral}
                style={{
                  padding: '6px 12px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#005BAA',
                  color: '#fff',
                  fontSize: '0.76rem',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                {copiedRef ? <><Check size={14} /> Link Tersalin</> : <><Copy size={14} /> Salin Link Affiliate</>}
              </button>
            </div>
          </div>

          {/* Form Sosmed Aktif & Pengaturan Waktu Share Serentak */}
          <form onSubmit={handleSaveSocialSchedule} style={{
            background: 'var(--bg-card)',
            padding: '22px',
            borderRadius: '20px',
            border: '1px solid var(--border-color)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Clock size={18} color="#005BAA" /> Profil Media Sosial Aktif & Jadwal Share Serentak
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Daftarkan akun media sosial yang aktif & pilih gelombang waktu agar kampanye share dilakukan serentak oleh seluruh mitra.
                </p>
              </div>
              {savedSocialAlert && (
                <span style={{ fontSize: '0.8rem', fontWeight: 'bold', color: '#0ca678', background: 'rgba(12,166,120,0.1)', padding: '6px 12px', borderRadius: '10px' }}>
                  ✅ Profil & Jadwal Share Serentak Disimpan!
                </span>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px', marginBottom: '12px' }}>
              {SOCIAL_SHARE_PLATFORMS.map(plat => (
                <div key={plat.id}>
                  <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 'bold', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    {plat.label}
                  </label>
                  <input
                    type="text"
                    placeholder={plat.placeholder}
                    value={affState.activeSocials?.[plat.id] || ''}
                    onChange={e => updateAffiliate(prev => ({
                      ...prev,
                      activeSocials: { ...(prev.activeSocials || {}), [plat.id]: e.target.value }
                    }))}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: '10px',
                      border: '1px solid var(--border-color)',
                      background: 'var(--bg-color)',
                      color: 'var(--text-main)',
                      fontSize: '0.84rem'
                    }}
                  />
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'flex-end' }}>
              <div style={{ flex: '2 1 260px' }}>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 'bold', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  Gelombang Waktu Share Serentak
                </label>
                <select
                  value={affState.simultaneousSlot || SIMULTANEOUS_SHARE_SLOTS[2].id}
                  onChange={e => updateAffiliate(prev => ({ ...prev, simultaneousSlot: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-color)',
                    color: 'var(--text-main)',
                    fontSize: '0.84rem'
                  }}
                >
                  {SIMULTANEOUS_SHARE_SLOTS.map(s => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div style={{ flex: '1 1 130px' }}>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 'bold', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  Jam Target (WIB)
                </label>
                <input
                  type="time"
                  value={affState.customShareTime || '19:00'}
                  onChange={e => updateAffiliate(prev => ({ ...prev, customShareTime: e.target.value }))}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-color)',
                    color: 'var(--text-main)',
                    fontSize: '0.84rem'
                  }}
                />
              </div>
              <button
                type="submit"
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#005BAA',
                  color: '#fff',
                  fontWeight: 'bold',
                  fontSize: '0.84rem',
                  cursor: 'pointer'
                }}
              >
                Simpan Jadwal Serentak
              </button>
            </div>
          </form>

          {/* Share Fitur & Dapatkan Poin Affiliate */}
          <div style={{ background: 'var(--bg-card)', padding: '22px', borderRadius: '20px', border: '1px solid var(--border-color)' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: '1.1rem', fontWeight: '800', color: 'var(--text-main)' }}>
              Bagikan Fitur BangunIn & Kumpulkan Poin Affiliate
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              Setiap fitur yang Anda bagikan ke jaringan media sosial aktif akan otomatis mencatat poin & estimasi insentif affiliate Anda.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
              {AFFILIATE_SHAREABLE_FEATURES.map(feat => (
                <div key={feat.id} style={{
                  background: 'var(--bg-color)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '16px',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px'
                }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '6px' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 'bold', color: '#0ca678', background: 'rgba(12,166,120,0.12)', padding: '3px 9px', borderRadius: '8px' }}>
                        +{feat.points} Pts
                      </span>
                      <span style={{ fontSize: '0.74rem', fontWeight: 'bold', color: '#005BAA' }}>
                        Insentif {formatRupiah(feat.incentiveRp)}
                      </span>
                    </div>
                    <h4 style={{ margin: '0 0 6px', fontSize: '0.94rem', fontWeight: '800', color: 'var(--text-main)' }}>{feat.title}</h4>
                    <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: '1.45' }}>"{feat.caption}"</p>
                  </div>

                  <button
                    onClick={() => handleShareFeature(feat)}
                    style={{
                      width: '100%',
                      padding: '10px',
                      borderRadius: '10px',
                      border: 'none',
                      background: 'linear-gradient(135deg, #005BAA, #004080)',
                      color: '#fff',
                      fontWeight: 'bold',
                      fontSize: '0.82rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px'
                    }}
                  >
                    <Share2 size={15} /> Share Serentak & Klaim Poin
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Katalog Penukaran Reward & Riwayat */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
            <div style={{ background: 'var(--bg-card)', padding: '20px', borderRadius: '20px', border: '1px solid var(--border-color)' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: '800', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Gift size={18} color="#f59f00" /> Tukar Poin Reward & Insentif
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {AFFILIATE_REWARDS_CATALOG.map(rew => (
                  <div key={rew.id} style={{
                    background: 'var(--bg-color)',
                    padding: '12px 14px',
                    borderRadius: '12px',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '10px'
                  }}>
                    <div>
                      <strong style={{ fontSize: '0.85rem', color: 'var(--text-main)', display: 'block' }}>{rew.title}</strong>
                      <span style={{ fontSize: '0.75rem', color: '#005BAA', fontWeight: 'bold' }}>{rew.costPoints} Poin</span>
                    </div>
                    <button
                      onClick={() => handleRedeemReward(rew)}
                      style={{
                        padding: '7px 12px',
                        borderRadius: '8px',
                        border: 'none',
                        background: (affState.points || 0) >= rew.costPoints ? '#0ca678' : 'var(--border-color)',
                        color: (affState.points || 0) >= rew.costPoints ? '#fff' : 'var(--text-muted)',
                        fontWeight: 'bold',
                        fontSize: '0.76rem',
                        cursor: 'pointer'
                      }}
                    >
                      Tukar
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: 'var(--bg-card)', padding: '20px', borderRadius: '20px', border: '1px solid var(--border-color)' }}>
              <h4 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: '800', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <TrendingUp size={18} color="#0ca678" /> Riwayat Share & Perolehan Poin
              </h4>
              {(!affState.shareHistory || affState.shareHistory.length === 0) ? (
                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  Belum ada riwayat share. Klik tombol "Share Serentak & Klaim Poin" di atas untuk mulai mengumpulkan poin affiliate!
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '260px', overflowY: 'auto' }}>
                  {affState.shareHistory.slice(0, 8).map(item => (
                    <div key={item.id} style={{ background: 'var(--bg-color)', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 'bold', color: 'var(--text-main)' }}>
                        <span>{item.featureTitle}</span>
                        <span style={{ color: '#0ca678' }}>+{item.pointsEarned} Pts</span>
                      </div>
                      <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                        Jadwal: {item.scheduledAt} • {item.timestamp}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════
          TAB 2: AKADEMI SALES MBR & TRAINER FOR TRAINER (ToT)
         ══════════════════════════════════════════════════════ */}
      {subTab === 'academy' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Academy & ToT Banner */}
          <div style={{
            background: 'linear-gradient(135deg, rgba(12,166,120,0.1), rgba(0,91,170,0.08))',
            border: '1px solid rgba(12,166,120,0.35)',
            borderRadius: '20px',
            padding: '24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px'
          }}>
            <div style={{ maxWidth: '680px' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#0ca678', fontWeight: 'bold', fontSize: '0.82rem', marginBottom: '6px' }}>
                <Users size={16} /> Untuk Mitra, Sales, Customer & Calon Pembeli Properti
              </div>
              <h3 style={{ margin: '0 0 6px', fontSize: '1.35rem', fontWeight: '900', color: 'var(--text-main)' }}>
                Akademi BangunIn & Sertifikasi Trainer for Trainer (ToT)
              </h3>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                Selain berjualan & mempromosikan unit properti, tingkatkan ilmu properti, audit legalitas, dan teknik edukasi pembeli. Selesaikan modul & kuis untuk meraih poin affiliate ekstra serta lisensi Trainer for Trainer (ToT).
              </p>
            </div>

            <div style={{
              background: 'var(--bg-card)',
              padding: '14px 18px',
              borderRadius: '16px',
              border: '1px solid var(--border-color)',
              textAlign: 'center',
              minWidth: '180px'
            }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 'bold' }}>PROGRES AKADEMI</div>
              <div style={{ fontSize: '1.4rem', fontWeight: '900', color: '#0ca678', margin: '4px 0' }}>
                {completedModules.length} / {BANGUNIN_ACADEMY_MODULES.length} Modul
              </div>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontSize: '0.74rem',
                fontWeight: 'bold',
                color: isToTCertified ? '#0ca678' : '#e67700'
              }}>
                {isToTCertified ? <><ShieldCheck size={14} /> Trainer ToT Tersertifikasi</> : <><Sparkles size={14} /> Dalam Pelatihan</>}
              </span>
            </div>
          </div>

          {/* Academy Modules List */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '16px' }}>
            {BANGUNIN_ACADEMY_MODULES.map(mod => {
              const isDone = completedModules.includes(mod.id);
              const isQuizOpen = activeQuizModuleId === mod.id;

              return (
                <div key={mod.id} style={{
                  background: 'var(--bg-card)',
                  borderRadius: '20px',
                  border: isDone ? '1.5px solid #0ca678' : '1px solid var(--border-color)',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '14px'
                }}>
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 'bold', padding: '4px 10px', borderRadius: '8px', background: 'rgba(0,91,170,0.1)', color: '#005BAA' }}>
                        {mod.track}
                      </span>
                      <span style={{ fontSize: '0.74rem', fontWeight: 'bold', color: isDone ? '#0ca678' : '#f59f00' }}>
                        {isDone ? '✅ Lulus' : `+${mod.pointsReward} Pts • ${mod.duration}`}
                      </span>
                    </div>

                    <h4 style={{ margin: '0 0 8px', fontSize: '1.02rem', fontWeight: '800', color: 'var(--text-main)', lineHeight: '1.35' }}>
                      {mod.title}
                    </h4>
                    <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                      {mod.summary}
                    </p>

                    <div style={{ background: 'var(--bg-color)', padding: '12px', borderRadius: '12px', border: '1px solid var(--border-color)' }}>
                      <strong style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: 'var(--text-main)', marginBottom: '6px' }}>
                        <BookOpen size={14} color="#0ca678" /> Materi Inti:
                      </strong>
                      <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '0.77rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
                        {mod.keyTakeaways.map((kt, idx) => (
                          <li key={idx}>{kt}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {isQuizOpen ? (
                    <div style={{ background: 'rgba(0,91,170,0.06)', padding: '14px', borderRadius: '14px', border: '1px solid rgba(0,91,170,0.2)' }}>
                      <strong style={{ display: 'block', fontSize: '0.82rem', color: 'var(--text-main)', marginBottom: '8px' }}>
                        Kuis Singkat: {mod.quizQuestion}
                      </strong>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
                        {mod.quizOptions.map((opt, idx) => (
                          <label key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                            <input
                              type="radio"
                              name={`quiz-${mod.id}`}
                              checked={selectedQuizAnswer === idx}
                              onChange={() => setSelectedQuizAnswer(idx)}
                            />
                            {opt}
                          </label>
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          onClick={() => handleSubmitQuiz(mod)}
                          style={{ flex: 1, padding: '8px', borderRadius: '8px', border: 'none', background: '#0ca678', color: '#fff', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer' }}
                        >
                          Kirim Jawaban
                        </button>
                        <button
                          onClick={() => { setActiveQuizModuleId(null); setSelectedQuizAnswer(null); }}
                          style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'transparent', color: 'var(--text-main)', fontSize: '0.8rem', cursor: 'pointer' }}
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => {
                        setActiveQuizModuleId(mod.id);
                        setSelectedQuizAnswer(null);
                      }}
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: '12px',
                        border: 'none',
                        background: isDone ? 'rgba(12,166,120,0.12)' : 'linear-gradient(135deg, #0ca678, #087f5b)',
                        color: isDone ? '#0ca678' : '#fff',
                        fontWeight: 'bold',
                        fontSize: '0.84rem',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px'
                      }}
                    >
                      {isDone ? <><CheckCircle2 size={16} /> Materi Selesai (Ulangi Kuis)</> : <><PlayCircle size={16} /> Pelajari & Ikuti Kuis (+{mod.pointsReward} Pts)</>}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
