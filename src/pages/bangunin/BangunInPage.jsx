import React, { useState } from 'react';
import { IpaymuCheckoutCard } from '../../components/IpaymuCheckoutButton';
import {
  Building2, SlidersHorizontal, HardHat, HeartHandshake,
  Users, ShieldCheck, Sparkles, ChevronRight, Award,
  TrendingUp, CheckCircle2, Home, Landmark, Trees, Lock, Unlock, Megaphone, GraduationCap
} from 'lucide-react';
import BackButton from '../../components/BackButton';
import HousingDatabase from './HousingDatabase';
import HouseConfigurator from './HouseConfigurator';
import ConstructionMonitoring from './ConstructionMonitoring';
import LivingEcosystem from './LivingEcosystem';
import RoleDashboards from './RoleDashboards';
import PromoAccessGateModal, { getStoredPromoAccess } from './PromoAccessGate';
import BangunInAcademyAffiliate from './BangunInAcademyAffiliate';

export default function BangunInPage() {
  const [activeTab, setActiveTab] = useState('database'); // 'database' | 'configurator' | 'monitoring' | 'living' | 'roles'
  const [selectedProjectForConfig, setSelectedProjectForConfig] = useState(null);
  const [userRole, setUserRole] = useState('CONSUMER'); // 'CONSUMER' | 'DEVELOPER' | 'BANK_OFFICER' | 'PROPERTY_MANAGER' | 'ADMIN'
  const [promoAccess, setPromoAccess] = useState(() => getStoredPromoAccess());
  const [showPromoGate, setShowPromoGate] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  const tabTitles = {
    configurator: 'Konfigurator Rumah & KPR BTN',
    monitoring: 'Monitoring BMW & Lelang Renovasi',
    living: 'Living Community & Kopdes',
    roles: 'Dashboard Multi-Role',
    academy: 'Affiliate, Share Serentak & Akademi ToT'
  };

  const requestTabChange = (tabId) => {
    if (tabId === 'database' || tabId === 'academy' || promoAccess.unlocked) {
      setActiveTab(tabId);
      return;
    }
    setPendingAction({ type: 'TAB', tabId, label: tabTitles[tabId] });
    setShowPromoGate(true);
  };

  const handleSelectProject = (project) => {
    if (!promoAccess.unlocked) {
      setPendingAction({ type: 'CONFIG_PROJECT', project, label: tabTitles.configurator });
      setShowPromoGate(true);
      return;
    }
    setSelectedProjectForConfig(project);
    setActiveTab('configurator');
    window.scrollTo({ top: 300, behavior: 'smooth' });
  };

  const handleGoToMonitoring = () => {
    if (!promoAccess.unlocked) {
      setPendingAction({ type: 'TAB', tabId: 'monitoring', label: tabTitles.monitoring });
      setShowPromoGate(true);
      return;
    }
    setActiveTab('monitoring');
    window.scrollTo({ top: 300, behavior: 'smooth' });
  };

  const handlePromoUnlocked = (payload) => {
    setPromoAccess(payload);
    setShowPromoGate(false);
    if (pendingAction?.type === 'CONFIG_PROJECT') {
      setSelectedProjectForConfig(pendingAction.project);
      setActiveTab('configurator');
      window.scrollTo({ top: 300, behavior: 'smooth' });
    } else if (pendingAction?.type === 'TAB') {
      setActiveTab(pendingAction.tabId);
    }
    setPendingAction(null);
  };

  return (
    <div style={{ paddingTop: 'var(--navbar-height, 160px)', paddingBottom: '120px', minHeight: '100vh', background: 'var(--bg-color)', transition: 'background 0.3s' }}>

      {/* ────────── HERO SECTION ────────── */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(0,91,170,0.08), rgba(12,166,120,0.12))',
        padding: '50px 0 60px',
        borderBottom: '1px solid var(--border-color)',
        marginBottom: '40px'
      }}>
        <div className="container" style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 20px' }}>
          <BackButton to="/" label="Kembali ke Beranda" />

          <div style={{ textAlign: 'center', maxWidth: '850px', margin: '0 auto' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 16px',
              borderRadius: '30px',
              background: 'rgba(0,91,170,0.1)',
              color: '#005BAA',
              fontWeight: 'bold',
              fontSize: '0.85rem',
              marginBottom: '16px'
            }}>
              <Landmark size={16} /> BTN Housingpreneur Ecosystem • 6-Pilar Property & Housing Ecosystem (v2.0)
            </div>

            <h1 style={{ fontSize: '2.8rem', fontWeight: '900', color: 'var(--text-main)', lineHeight: '1.2', margin: '0 0 16px', letterSpacing: '-0.5px' }}>
              BangunIn: Ekosistem Digital <br />
              <span style={{ color: '#005BAA' }}>Perumahan & Properti</span> • <span style={{ color: 'var(--primary)' }}>Komunitas Hijau</span>
            </h1>

            <p style={{ fontSize: '1.1rem', color: 'var(--text-muted)', lineHeight: '1.6', margin: '0 0 28px' }}>
              Platform terpadu untuk seluruh developer, mitra, dan pembeli properti Indonesia: mulai dari penelusuran 3 Sub-DB perumahan & audit legalitas terverifikasi, konfigurasi 6 desain ramah gempa & KPR BTN, monitoring konstruksi berbasis geotag & kontrol BMW (Biaya, Mutu, Waktu), lelang renovasi kontraktor lokal, hingga ekosistem pasca-huni & akademi affiliate.
            </p>

            {/* Metric Highlights */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: '16px',
              background: 'var(--bg-card)',
              padding: '20px',
              borderRadius: '20px',
              border: '1px solid var(--border-color)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.05)'
            }}>
              <div>
                <span style={{ display: 'block', fontSize: '1.5rem', fontWeight: '900', color: '#005BAA' }}>770+ Unit</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Unit Properti Terdaftar</span>
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '1.5rem', fontWeight: '900', color: 'var(--primary)' }}>5% Fixed</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Bunga KPR FLPP Bank BTN</span>
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '1.5rem', fontWeight: '900', color: '#f59f00' }}>±2.1 Meter</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Akurasi Geotag Konstruksi</span>
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '1.5rem', fontWeight: '900', color: '#2b8a3e' }}>1.840 Ton</span>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Serapan Karbon CO₂e</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ────────── MAIN TABS NAVIGATION ────────── */}
      <div className="container" style={{ maxWidth: '1200px', margin: '0 auto', padding: '0 20px' }}>

        {/* Status Bar Akses Gratis & Media Promosi */}
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
          padding: '12px 18px',
          borderRadius: '16px',
          marginBottom: '16px',
          background: promoAccess.unlocked ? 'rgba(12,166,120,0.08)' : 'rgba(245,159,0,0.1)',
          border: promoAccess.unlocked ? '1px solid rgba(12,166,120,0.35)' : '1px solid rgba(245,159,0,0.4)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.84rem', color: 'var(--text-main)' }}>
            {promoAccess.unlocked ? <Unlock size={18} color="#0ca678" /> : <Megaphone size={18} color="#e67700" />}
            <span>
              {promoAccess.unlocked
                ? <><strong>Akses Gratis Penuh Aktif!</strong> Status Anda: <em>Mitra Promosi Produk BangunIn</em> (Follow & Share terverifikasi).</>
                : <><strong>Akses Gratis Bersyarat:</strong> Database perumahan terbuka bebas. Untuk membuka Konfigurator KPR, Monitoring/Lelang Renovasi & Ekosistem, cukup Follow, Share & Aktifkan Promosi.</>}
            </span>
          </div>
          {!promoAccess.unlocked && (
            <button
              onClick={() => {
                setPendingAction(null);
                setShowPromoGate(true);
              }}
              style={{
                padding: '7px 14px',
                borderRadius: '10px',
                border: 'none',
                background: '#e67700',
                color: '#fff',
                fontWeight: 'bold',
                fontSize: '0.8rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Unlock size={14} /> Buka Akses Gratis
            </button>
          )}
        </div>

        <div style={{
          display: 'flex',
          gap: '10px',
          overflowX: 'auto',
          padding: '8px',
          background: 'var(--bg-card)',
          borderRadius: '20px',
          border: '1px solid var(--border-color)',
          boxShadow: '0 6px 24px rgba(0,0,0,0.04)',
          marginBottom: '32px'
        }}>
          {[
            { id: 'database', label: '1. Database Perumahan', icon: Building2, desc: '3 Sub-DB & Pemerintah' },
            { id: 'configurator', label: '2. Konfigurator & KPR', icon: SlidersHorizontal, desc: '6 Desain, BI & Appraisal' },
            { id: 'monitoring', label: '3. Monitoring & BMW', icon: HardHat, desc: 'Biaya, Mutu, Waktu, Garansi' },
            { id: 'living', label: '4. Living Community', icon: HeartHandshake, desc: 'E-Toll BTN, Kopdes, Warga' },
            {
              id: 'roles',
              label: (
                <>
                  5. Dashboard <br />
                  <span style={{ whiteSpace: 'nowrap' }}>Multi-Role</span>
                </>
              ),
              icon: Users,
              desc: '5 Peran Pengguna'
            },
            {
              id: 'academy',
              label: '6. Affiliate & Akademi',
              icon: GraduationCap,
              desc: 'Share Serentak, Poin & ToT'
            }
          ].map(tab => {
            const isActive = activeTab === tab.id;
            const isLocked = tab.id !== 'database' && tab.id !== 'academy' && !promoAccess.unlocked;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => requestTabChange(tab.id)}
                style={{
                  flex: 1,
                  padding: '14px 18px',
                  borderRadius: '16px',
                  border: 'none',
                  background: isActive ? 'linear-gradient(135deg, #005BAA, #004080)' : 'transparent',
                  color: isActive ? '#fff' : 'var(--text-main)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  transition: 'all 0.2s',
                  minWidth: '200px'
                }}
              >
                <div style={{
                  width: '36px',
                  height: '36px',
                  borderRadius: '10px',
                  background: isActive ? 'rgba(255,255,255,0.2)' : 'var(--bg-color)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: isActive ? '#fff' : '#005BAA',
                  flexShrink: 0
                }}>
                  <Icon size={20} />
                </div>
                <div>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.9rem', fontWeight: 'bold', lineHeight: '1.25', marginBottom: '2px' }}>
                    {tab.label}
                    {isLocked && <Lock size={13} style={{ opacity: 0.75 }} />}
                  </span>
                  <span style={{ fontSize: '0.75rem', opacity: isActive ? 0.85 : 0.6 }}>{tab.desc}</span>
                </div>
              </button>
            );
          })}
        </div>

        {/* ────────── ACTIVE TAB VIEW ────────── */}
        <div>
          {activeTab === 'database' && (
            <HousingDatabase onSelectForConfigurator={handleSelectProject} />
          )}

          {activeTab === 'configurator' && (
            <HouseConfigurator
              initialProject={selectedProjectForConfig}
              onGoToMonitoring={handleGoToMonitoring}
            />
          )}

          {activeTab === 'monitoring' && (
            <ConstructionMonitoring currentUserRole={userRole} />
          )}

          {activeTab === 'living' && (
            <LivingEcosystem />
          )}

          {activeTab === 'roles' && (
            <RoleDashboards currentRole={userRole} onChangeRole={setUserRole} />
          )}

          {activeTab === 'academy' && (
            <BangunInAcademyAffiliate />
          )}
        </div>

        <IpaymuCheckoutCard
          title="Konsultasi & RAB BangunIn Konstruksi Bambu"
          description="Pesan paket konsultasi teknis, audit legalitas, dan penyusunan RAB konstruksi bambu via iPaymu."
          priceLabel="Rp 150.000"
          sourceModule="bangunin"
          productId="BANGUNIN-CONSULT"
          returnPath="/bangunin"
        />

      </div>

      <PromoAccessGateModal
        isOpen={showPromoGate}
        onClose={() => {
          setShowPromoGate(false);
          setPendingAction(null);
        }}
        onUnlocked={handlePromoUnlocked}
        targetLabel={pendingAction?.label}
      />

    </div>
  );
}
