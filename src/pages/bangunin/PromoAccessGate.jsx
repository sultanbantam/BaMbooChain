import React, { useState } from 'react';
import {
  Lock, Unlock, UserPlus, Share2, Megaphone, CheckCircle2,
  Copy, Check, X, Sparkles, ExternalLink, Clock, Award
} from 'lucide-react';
import { SOCIAL_SHARE_PLATFORMS, SIMULTANEOUS_SHARE_SLOTS } from '../../data/banguninData';

const STORAGE_KEY = 'bangunin_promo_access_v1';
export const AFFILIATE_STORAGE_KEY = 'bangunin_affiliate_v1';

export function getStoredPromoAccess() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.unlocked) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return { unlocked: false, followed: false, shared: false, promoActive: false };
}

export function getStoredAffiliateState() {
  try {
    const raw = localStorage.getItem(AFFILIATE_STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore storage errors
  }
  return {
    referralCode: `BNI-${Math.random().toString(36).substring(2, 7).toUpperCase()}`,
    points: 120,
    totalShares: 0,
    estimatedIncentiveRp: 0,
    activeSocials: { whatsapp: '', instagram: '' },
    simultaneousSlot: SIMULTANEOUS_SHARE_SLOTS[2].id,
    customShareTime: '19:00',
    shareHistory: [],
    redeemedRewards: []
  };
}

export function saveAffiliateState(nextState) {
  try {
    localStorage.setItem(AFFILIATE_STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // ignore storage errors
  }
}

export default function PromoAccessGateModal({ isOpen, onClose, onUnlocked, targetLabel }) {
  const [followed, setFollowed] = useState(false);
  const [shared, setShared] = useState(false);
  const [promoActive, setPromoActive] = useState(false);
  const [copiedPromo, setCopiedPromo] = useState(false);

  // Form Sosmed Aktif & Waktu Share Serentak
  const [activeSocials, setActiveSocials] = useState(() => {
    const existing = getStoredAffiliateState();
    return existing.activeSocials || { whatsapp: '', instagram: '' };
  });
  const [simultaneousSlot, setSimultaneousSlot] = useState(() => {
    const existing = getStoredAffiliateState();
    return existing.simultaneousSlot || SIMULTANEOUS_SHARE_SLOTS[2].id;
  });
  const [customShareTime, setCustomShareTime] = useState('19:00');

  if (!isOpen) return null;

  const filledSocialCount = Object.values(activeSocials).filter(v => v && v.trim().length > 1).length;
  const hasActiveSocialForm = filledSocialCount >= 1 && Boolean(simultaneousSlot);

  const shareUrl = 'https://www.bamboochain.id/#/bangunin?ref=mitra-promosi';
  const promoCaption = `🏡 Cari rumah & properti ramah gempa serta simulasi KPR BTN? Cek ekosistem BangunIn di ${shareUrl} — lengkap dengan audit legalitas PBG/SLF/IKPPR & lelang renovasi kontraktor lokal!`;

  const handleSocialInputChange = (platformId, val) => {
    setActiveSocials(prev => ({ ...prev, [platformId]: val }));
  };

  const handleFollow = () => {
    window.open('https://www.instagram.com/bamboochain.id', '_blank', 'noopener,noreferrer');
    setFollowed(true);
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'BangunIn - BaMbooChain',
          text: promoCaption,
          url: shareUrl
        });
        setShared(true);
        return;
      } catch {
        // fallback to WhatsApp
      }
    }
    const waUrl = `https://wa.me/?text=${encodeURIComponent(promoCaption)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
    setShared(true);
  };

  const handleCopyPromo = () => {
    navigator.clipboard?.writeText(promoCaption);
    setCopiedPromo(true);
    setPromoActive(true);
    setTimeout(() => setCopiedPromo(false), 2500);
  };

  const allDone = followed && shared && promoActive && hasActiveSocialForm;

  const handleConfirmUnlock = () => {
    if (!allDone) return;
    const payload = {
      unlocked: true,
      followed: true,
      shared: true,
      promoActive: true,
      activeSocials,
      simultaneousSlot,
      customShareTime,
      unlockedAt: new Date().toISOString()
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }

    // Update affiliate state with initial bonus & social schedule
    const prevAff = getStoredAffiliateState();
    const selectedSlotLabel = SIMULTANEOUS_SHARE_SLOTS.find(s => s.id === simultaneousSlot)?.label || customShareTime;
    const nextAff = {
      ...prevAff,
      points: (prevAff.points || 0) + 100,
      totalShares: (prevAff.totalShares || 0) + 1,
      estimatedIncentiveRp: (prevAff.estimatedIncentiveRp || 0) + 25000,
      activeSocials,
      simultaneousSlot,
      customShareTime,
      shareHistory: [
        {
          id: `sh-${Date.now()}`,
          featureTitle: 'Aktivasi Mitra Promosi & Share Serentak',
          platforms: Object.keys(activeSocials).filter(k => activeSocials[k]?.trim()),
          scheduledAt: selectedSlotLabel,
          pointsEarned: 100,
          timestamp: new Date().toLocaleString('id-ID')
        },
        ...(prevAff.shareHistory || [])
      ]
    };
    saveAffiliateState(nextAff);
    onUnlocked(payload, nextAff);
  };

  const stepStyle = (done) => ({
    background: done ? 'rgba(12,166,120,0.08)' : 'var(--bg-color)',
    border: done ? '1.5px solid #0ca678' : '1px solid var(--border-color)',
    borderRadius: '14px',
    padding: '12px 14px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '12px',
    flexWrap: 'wrap'
  });

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0,0,0,0.65)',
      backdropFilter: 'blur(6px)',
      zIndex: 100050,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '16px',
      overflowY: 'auto'
    }}>
      <div style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-color)',
        borderRadius: '24px',
        width: '100%',
        maxWidth: '640px',
        maxHeight: '92vh',
        overflowY: 'auto',
        padding: '26px',
        boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
        position: 'relative'
      }}>
        <button
          onClick={onClose}
          aria-label="Tutup"
          style={{
            position: 'absolute',
            top: '18px',
            right: '18px',
            background: 'var(--bg-color)',
            border: '1px solid var(--border-color)',
            borderRadius: '50%',
            width: '34px',
            height: '34px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: 'var(--text-main)'
          }}
        >
          <X size={18} />
        </button>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '5px 12px', borderRadius: '20px', background: 'rgba(0,91,170,0.1)', color: '#005BAA', fontWeight: 'bold', fontSize: '0.78rem', marginBottom: '10px' }}>
          <Lock size={14} /> Akses Gratis + Bonus +100 Poin Affiliate
        </div>

        <h3 style={{ margin: '0 0 6px', fontSize: '1.3rem', fontWeight: '900', color: 'var(--text-main)' }}>
          Buka {targetLabel || 'Fitur Lengkap BangunIn'} Secara Gratis
        </h3>
        <p style={{ margin: '0 0 16px', fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: '1.5' }}>
          Isi akun media sosial aktif & jadwal <strong>Share Serentak</strong>, lalu selesaikan <strong>Follow, Share & Aktivasi Media Promosi</strong> untuk membuka akses penuh sekaligus mendapat poin affiliate.
        </p>

        {/* Form Sosmed Aktif & Waktu Share Serentak */}
        <div style={{
          background: 'var(--bg-color)',
          border: hasActiveSocialForm ? '1.5px solid #0ca678' : '1px solid var(--border-color)',
          borderRadius: '16px',
          padding: '14px 16px',
          marginBottom: '14px'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '6px' }}>
            <strong style={{ fontSize: '0.88rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Clock size={16} color="#005BAA" /> 1. Data Media Sosial Aktif & Jadwal Share Serentak
            </strong>
            <span style={{ fontSize: '0.74rem', fontWeight: 'bold', color: hasActiveSocialForm ? '#0ca678' : '#e67700' }}>
              {filledSocialCount} Sosmed Terisi {hasActiveSocialForm ? '✓' : '(Min. 1)'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', marginBottom: '10px' }}>
            {SOCIAL_SHARE_PLATFORMS.map(plat => (
              <div key={plat.id}>
                <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 'bold', color: 'var(--text-muted)', marginBottom: '3px' }}>
                  {plat.label}
                </label>
                <input
                  type="text"
                  placeholder={plat.placeholder}
                  value={activeSocials[plat.id] || ''}
                  onChange={e => handleSocialInputChange(plat.id, e.target.value)}
                  style={{
                    width: '100%',
                    padding: '7px 10px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-color)',
                    background: 'var(--bg-card)',
                    color: 'var(--text-main)',
                    fontSize: '0.8rem'
                  }}
                />
              </div>
            ))}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '8px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 'bold', color: 'var(--text-muted)', marginBottom: '3px' }}>
                Gelombang Waktu Share Serentak *
              </label>
              <select
                value={simultaneousSlot}
                onChange={e => setSimultaneousSlot(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-card)',
                  color: 'var(--text-main)',
                  fontSize: '0.8rem'
                }}
              >
                {SIMULTANEOUS_SHARE_SLOTS.map(slot => (
                  <option key={slot.id} value={slot.id}>{slot.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 'bold', color: 'var(--text-muted)', marginBottom: '3px' }}>
                Jam Spesifik (WIB)
              </label>
              <input
                type="time"
                value={customShareTime}
                onChange={e => setCustomShareTime(e.target.value)}
                style={{
                  width: '100%',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-card)',
                  color: 'var(--text-main)',
                  fontSize: '0.8rem'
                }}
              />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '18px' }}>
          {/* Step 2: Follow */}
          <div style={stepStyle(followed)}>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontWeight: '800', fontSize: '0.86rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <UserPlus size={15} color="#005BAA" /> 2. Follow Akun Resmi BaMbooChain
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Ikuti kanal resmi untuk update kuota KPR FLPP & proyek terverifikasi.
              </div>
            </div>
            <button
              onClick={handleFollow}
              style={{
                padding: '7px 13px',
                borderRadius: '10px',
                border: 'none',
                background: followed ? '#0ca678' : '#005BAA',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              {followed ? <><CheckCircle2 size={14} /> Sudah Follow</> : <><ExternalLink size={14} /> Follow</>}
            </button>
          </div>

          {/* Step 3: Share */}
          <div style={stepStyle(shared)}>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontWeight: '800', fontSize: '0.86rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Share2 size={15} color="#005BAA" /> 3. Share Halaman BangunIn
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Bagikan link ke WhatsApp / grup komunitas sesuai jadwal serentak.
              </div>
            </div>
            <button
              onClick={handleShare}
              style={{
                padding: '7px 13px',
                borderRadius: '10px',
                border: 'none',
                background: shared ? '#0ca678' : '#005BAA',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              {shared ? <><CheckCircle2 size={14} /> Sudah Share</> : <><Share2 size={14} /> Bagikan</>}
            </button>
          </div>

          {/* Step 4: Media Promosi Produk */}
          <div style={stepStyle(promoActive)}>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <div style={{ fontWeight: '800', fontSize: '0.86rem', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Megaphone size={15} color="#005BAA" /> 4. Aktifkan Media Promosi & Affiliate
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Salin materi promosi produk properti & dapatkan +100 Poin Affiliate.
              </div>
            </div>
            <button
              onClick={handleCopyPromo}
              style={{
                padding: '7px 13px',
                borderRadius: '10px',
                border: 'none',
                background: promoActive ? '#0ca678' : '#f59f00',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.78rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              {copiedPromo ? <><Check size={14} /> Tersalin!</> : promoActive ? <><CheckCircle2 size={14} /> Promosi Aktif</> : <><Copy size={14} /> Salin Kit</>}
            </button>
          </div>
        </div>

        <button
          disabled={!allDone}
          onClick={handleConfirmUnlock}
          style={{
            width: '100%',
            padding: '13px 20px',
            borderRadius: '14px',
            border: 'none',
            background: allDone ? 'linear-gradient(135deg, #0ca678, #087f5b)' : 'var(--border-color)',
            color: allDone ? '#fff' : 'var(--text-muted)',
            fontWeight: '900',
            fontSize: '0.92rem',
            cursor: allDone ? 'pointer' : 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px'
          }}
        >
          {allDone
            ? <><Award size={18} /> Buka Akses Gratis & Klaim +100 Poin Affiliate</>
            : <><Sparkles size={18} /> Lengkapi Form Sosmed & 3 Langkah ({[hasActiveSocialForm, followed, shared, promoActive].filter(Boolean).length}/4)</>}
        </button>
      </div>
    </div>
  );
}
