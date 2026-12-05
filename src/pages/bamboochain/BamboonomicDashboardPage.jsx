import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, CheckCircle2, Clock, Coins, ExternalLink, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import BackButton from '../../components/BackButton';
import { useAuth } from '../../context/AuthContext';
import { useWeb3 } from '../../context/Web3Context';
import { BMC_CONTRACT_CONFIG, formatMicroBmc, resolveWalletStatus } from '../../services/bamboonomic/bamboonomicCore';
import { fetchUserBamboonomicDashboard, requestBamboonomicClaim } from '../../services/bamboonomic/bamboonomicService';

const BamboonomicDashboardPage = () => {
  const { user } = useAuth();
  const { rawBmcBalance, walletAddress: connectedWeb3Address } = useWeb3();
  const walletInfo = resolveWalletStatus(user);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [claiming, setClaiming] = useState(false);
  const [claimMsg, setClaimMsg] = useState('');
  const [activeTab, setActiveTab] = useState('OVERVIEW'); // OVERVIEW | ACTIVITIES | REWARDS | REFERRAL | TERMS

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetchUserBamboonomicDashboard(user?.id || user?.uid);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user?.id, user?.uid]);

  const activityStats = useMemo(() => {
    if (!data) return [];
    return (data.activityTypes || []).map((act) => {
      const actEvents = (data.events || []).filter((e) => e.activity_type === act.id);
      const earnedMicro = (data.ledger || [])
        .filter((l) => l.activity_type === act.id && l.entry_type === 'CREDIT' && l.status === 'APPROVED')
        .reduce((s, l) => s + Number(l.amount_micro_bmc || 0), 0);
      return {
        ...act,
        eventCount: actEvents.length,
        verifiedCount: actEvents.filter((e) => e.status === 'VERIFIED').length,
        pendingCount: actEvents.filter((e) => e.status === 'PENDING_REVIEW').length,
        earnedMicro
      };
    });
  }, [data]);

  const handleClaim = async () => {
    if (!user?.id && !user?.uid) return;
    setClaiming(true);
    setClaimMsg('');
    try {
      const res = await requestBamboonomicClaim({ userId: user.id || user.uid });
      setClaimMsg(`✅ Permintaan klaim #${res.claim?.id} berhasil dibuat (${formatMicroBmc(res.claim?.amount_micro_bmc || 0)} BMC).`);
      await loadData();
    } catch (err) {
      setClaimMsg(`⚠️ ${err.message}`);
    } finally {
      setClaiming(false);
    }
  };

  const summary = data?.summary || {
    approved_micro_bmc: 0,
    reversed_micro_bmc: 0,
    reserved_micro_bmc: 0,
    converted_micro_bmc: 0,
    claimable_micro_bmc: 0,
    pending_claim_micro_bmc: 0,
    paid_micro_bmc: 0,
    pending_review_events_count: 0,
    total_events_count: 0
  };

  const referralTxs = (user?.transactions || []).filter((tx) =>
    String(tx.description || '').toLowerCase().includes('referral')
  );

  return (
    <div style={{ paddingTop: 'var(--navbar-height, 140px)', paddingBottom: '80px', minHeight: '100vh', background: 'var(--bg-color)' }}>
      <div className="container" style={{ maxWidth: '1120px', margin: '0 auto', padding: '0 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
          <BackButton to="/bamboochain/token-wallet" label="Kembali ke Token Wallet" />
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 14px',
              borderRadius: '10px',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-card)',
              color: 'var(--text-main)',
              fontWeight: '700',
              cursor: 'pointer'
            }}
          >
            <RefreshCw size={15} /> {loading ? 'Memuat...' : 'Sinkronkan Data'}
          </button>
        </div>

        {/* HERO */}
        <div style={{
          background: 'linear-gradient(135deg, #064e3b 0%, #047857 100%)',
          color: '#ffffff',
          borderRadius: '24px',
          padding: '26px',
          marginBottom: '22px'
        }}>
          <div style={{ fontSize: '0.78rem', fontWeight: '800', color: '#a7f3d0', marginBottom: '6px' }}>
            BAMBOONOMIC • TAHAP 1: INTERNAL REWARD WALLET ({walletInfo.status})
          </div>
          <h1 style={{ fontSize: '1.8rem', fontWeight: '900', margin: '0 0 8px' }}>
            Dasbor Kontribusi &amp; Reward Internal
          </h1>
          <p style={{ margin: '0 0 10px', fontSize: '0.9rem', color: '#ecfdf5', maxWidth: '820px', lineHeight: 1.55 }}>
            Dompet Internal BaMbooChain: <strong>{walletInfo.internalAddress || user?.walletAddress || 'Belum tersedia'}</strong> • Saldo Internal Aplikasi: <strong>{Number(user?.bmcBalance || 0).toLocaleString('id-ID')} BMC (Internal)</strong>
            {connectedWeb3Address && (
              <> • Saldo On-Chain BSC ({connectedWeb3Address.slice(0, 6)}...{connectedWeb3Address.slice(-4)}): <strong>{Number(rawBmcBalance || 0).toLocaleString('id-ID')} BMC</strong></>
            )}
          </p>
          <div style={{ fontSize: '0.78rem', color: '#fef3c7', background: 'rgba(0,0,0,0.22)', padding: '8px 12px', borderRadius: '10px', display: 'inline-block' }}>
            ℹ️ Catatan: Saldo &amp; reward internal tercatat di buku besar BaMbooChain dan <strong>belum merupakan token BMC on-chain</strong> sebelum kebijakan Konversi Tahap 2 diaktifkan.
          </div>
        </div>

        {/* KPI OVERVIEW (8-POINT RECONCILIATION) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px', marginBottom: '22px' }}>
          {[
            { label: 'SALDO INTERNAL BMC', val: `${Number(user?.bmcBalance || 0).toLocaleString('id-ID')} BMC`, color: '#047857', icon: <Coins size={18} /> },
            { label: 'REWARD DISETUJUI (INTERNAL)', val: `${formatMicroBmc(summary.approved_micro_bmc)} BMC`, color: '#10b981', icon: <CheckCircle2 size={18} /> },
            { label: 'SIAP DIKLAIM (INTERNAL)', val: `${formatMicroBmc(summary.claimable_micro_bmc)} BMC`, color: '#059669', icon: <Award size={18} /> },
            { label: 'MENUNGGU VERIFIKASI', val: `${summary.pending_review_events_count} Aktivitas`, color: '#d97706', icon: <Clock size={18} /> },
            { label: 'REWARD DIBATALKAN (REVERSED)', val: `${formatMicroBmc(summary.reversed_micro_bmc)} BMC`, color: '#dc2626', icon: <ShieldCheck size={18} /> },
            { label: 'ELIGIBILITAS KONVERSI TAHAP 2', val: walletInfo.status === 'EXTERNAL_CONNECTED' ? 'Siap (Menunggu Kebijakan)' : 'Dompet Internal (Tahap 1)', color: '#0284c7', icon: <ExternalLink size={18} /> }
          ].map((kpi) => (
            <div key={kpi.label} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '18px', padding: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', fontWeight: '800', color: 'var(--text-muted)', marginBottom: '6px' }}>
                {kpi.icon} {kpi.label}
              </div>
              <div style={{ fontSize: '1.45rem', fontWeight: '900', color: kpi.color }}>
                {kpi.val}
              </div>
            </div>
          ))}
        </div>

        {/* TABS */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '18px' }}>
          {[
            { id: 'OVERVIEW', label: 'Peluang Kontribusi (17 Pilar)' },
            { id: 'ACTIVITIES', label: `Aktivitas Saya (${summary.total_events_count})` },
            { id: 'REWARDS', label: 'Klaim & Riwayat Payout' },
            { id: 'LEDGER', label: `Buku Besar (${(data?.ledger || []).length})` },
            { id: 'REFERRAL', label: 'Referral' },
            { id: 'TERMS', label: 'Ketentuan Program' }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              style={{
                padding: '9px 16px',
                borderRadius: '12px',
                border: '1px solid var(--border-color)',
                background: activeTab === t.id ? '#047857' : 'var(--bg-card)',
                color: activeTab === t.id ? '#ffffff' : 'var(--text-main)',
                fontWeight: '800',
                fontSize: '0.84rem',
                cursor: 'pointer'
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === 'OVERVIEW' && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '12px' }}>
            {activityStats.map((act) => (
              <div key={act.id} style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '16px', padding: '16px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '10px' }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: '900', background: 'rgba(16,185,129,0.12)', color: '#047857', padding: '3px 8px', borderRadius: '8px' }}>
                      {act.id} • Bobot {(act.weight_bps / 100).toFixed(0)}%
                    </span>
                    <span style={{ fontSize: '0.72rem', fontWeight: '700', color: 'var(--text-muted)' }}>
                      {act.requires_manual_review ? 'Verifikasi Validator' : 'Otomatis Tervalidasi'}
                    </span>
                  </div>
                  <div style={{ fontWeight: '800', color: 'var(--text-main)', fontSize: '0.95rem', marginBottom: '4px' }}>
                    {act.name}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Kontribusi Anda: <strong>{act.verifiedCount} terverifikasi</strong> ({act.pendingCount} pending) • Diperoleh: <strong>{formatMicroBmc(act.earnedMicro)} BMC</strong>
                  </div>
                </div>
                <Link
                  to={act.route || '/'}
                  style={{ fontSize: '0.8rem', fontWeight: '800', color: '#059669', textDecoration: 'none' }}
                >
                  Buka Modul {act.source_module} ➔
                </Link>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'ACTIVITIES' && (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '18px', padding: '20px' }}>
            <h3 style={{ margin: '0 0 12px', color: 'var(--text-main)' }}>Riwayat Aktivitas Bamboonomic</h3>
            {(data?.events || []).length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>Belum ada aktivitas Bamboonomic yang tercatat untuk akun ini.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {data.events.map((ev) => (
                  <div key={ev.id} style={{ padding: '12px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: '800', color: 'var(--text-main)' }}>{ev.activity_type} • {ev.source_module}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Ref: {ev.source_record_id} • {ev.created_at}</div>
                    </div>
                    <span style={{ fontSize: '0.75rem', fontWeight: '900', padding: '4px 10px', borderRadius: '8px', background: ev.status === 'VERIFIED' ? '#d1fae5' : ev.status === 'REJECTED' ? '#fee2e2' : '#fef3c7', color: ev.status === 'VERIFIED' ? '#047857' : ev.status === 'REJECTED' ? '#dc2626' : '#b45309' }}>
                      {ev.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'REWARDS' && (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '18px', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
              <div>
                <h3 style={{ margin: '0 0 4px', color: 'var(--text-main)' }}>Klaim &amp; Payout BMC</h3>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Kontrak BMC (BSC): <code>{BMC_CONTRACT_CONFIG.address}</code>
                </div>
              </div>
              <button
                type="button"
                disabled={claiming || summary.claimable_micro_bmc <= 0}
                onClick={handleClaim}
                style={{
                  background: summary.claimable_micro_bmc > 0 ? '#059669' : '#94a3b8',
                  color: '#ffffff',
                  border: 'none',
                  padding: '10px 18px',
                  borderRadius: '12px',
                  fontWeight: '800',
                  cursor: summary.claimable_micro_bmc > 0 ? 'pointer' : 'not-allowed'
                }}
              >
                {claiming ? 'Memproses...' : `Ajukan Klaim (${formatMicroBmc(summary.claimable_micro_bmc)} BMC)`}
              </button>
            </div>
            {claimMsg && <div style={{ marginBottom: '12px', fontWeight: '700', fontSize: '0.86rem' }}>{claimMsg}</div>}
            {(data?.claims || []).length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>Belum ada riwayat klaim reward.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {data.claims.map((clm) => {
                  const payout = (data.payouts || []).find((p) => p.claim_id === clm.id);
                  return (
                    <div key={clm.id} style={{ padding: '12px', borderRadius: '12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <div>
                        <div style={{ fontWeight: '800', color: 'var(--text-main)' }}>Klaim #{clm.id} • {formatMicroBmc(clm.amount_micro_bmc)} BMC</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>Wallet: {clm.wallet_address}</div>
                        {payout?.transaction_hash && !String(payout.transaction_hash).startsWith('0xmock_') && (
                          <a href={`${BMC_CONTRACT_CONFIG.explorerTxUrl}${payout.transaction_hash}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.76rem', color: '#0284c7', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            TX: {payout.transaction_hash} <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                      <span style={{ fontWeight: '800', fontSize: '0.78rem', color: clm.status === 'PAID' ? '#047857' : '#b45309' }}>{clm.status}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'LEDGER' && (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '18px', padding: '20px' }}>
            <h3 style={{ margin: '0 0 12px', color: 'var(--text-main)' }}>Buku Besar Reward (Ledger) &amp; Riwayat Dompet Internal</h3>
            {(data?.ledger || []).length === 0 ? (
              <p style={{ color: 'var(--text-muted)', marginBottom: '16px' }}>Belum ada entri buku besar Bamboonomic.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '20px' }}>
                {data.ledger.map((l) => (
                  <div key={l.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: '800', fontSize: '0.86rem', color: 'var(--text-main)' }}>{l.entry_type} • {l.activity_type}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Ref: {l.reference_id || l.event_id} • {l.created_at}</div>
                    </div>
                    <strong style={{ color: l.entry_type === 'REVERSAL' ? '#dc2626' : l.entry_type === 'CLAIM_DEBIT' ? '#d97706' : '#059669' }}>
                      {l.entry_type === 'CREDIT' ? '+' : '-'}{formatMicroBmc(l.amount_micro_bmc)} BMC
                    </strong>
                  </div>
                ))}
              </div>
            )}
            <h4 style={{ margin: '0 0 10px', color: 'var(--text-main)' }}>Riwayat Transaksi Dompet Internal ({(user?.transactions || []).length})</h4>
            {(user?.transactions || []).length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>Belum ada transaksi dompet internal.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {user.transactions.slice(0, 25).map((tx) => (
                  <div key={tx.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-secondary)', display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontSize: '0.82rem', color: 'var(--text-main)' }}>{tx.description} <small style={{ color: 'var(--text-muted)' }}>({tx.date})</small></span>
                    <strong style={{ color: String(tx.amount).startsWith('-') ? '#dc2626' : '#059669' }}>{tx.amount} BMC</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'REFERRAL' && (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '18px', padding: '20px' }}>
            <h3 style={{ margin: '0 0 8px', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Users size={18} color="#059669" /> Program Referral Ekosistem (ACT03)
            </h3>
            <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
              Kode Referral Anda: <strong>{user?.username || '-'}</strong> • Total Referral Terklaim: <strong>{(user?.claimedReferrals || []).length}</strong>
            </p>
            {referralTxs.length === 0 ? (
              <p style={{ color: 'var(--text-muted)', margin: 0 }}>Belum ada riwayat bonus referral.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {referralTxs.map((tx) => (
                  <div key={tx.id} style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>{tx.description}</span>
                    <strong style={{ color: '#059669' }}>{tx.amount} BMC</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'TERMS' && (
          <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '18px', padding: '22px', lineHeight: 1.65, fontSize: '0.88rem', color: 'var(--text-main)' }}>
            <h3 style={{ margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldCheck size={18} color="#059669" /> Ketentuan Program &amp; Pengungkapan Bamboonomic
            </h3>
            <ul style={{ margin: 0, paddingLeft: '20px' }}>
              <li><strong>Perhitungan Reward:</strong> Reward dihitung berdasarkan bobot kategori (17 pilar), skor kualitas, verifikasi validator/admin, pengali dampak, serta sisa anggaran periode yang disetujui.</li>
              <li><strong>Tidak Ada Jaminan Imbal Hasil Finansial:</strong> BMC adalah token utilitas ekosistem; Bamboonomic tidak menjanjikan penghasilan tetap atau keuntungan investasi.</li>
              <li><strong>Aturan Verifikasi &amp; Anti-Fraud:</strong> Aktivitas berulang otomatis, self-referral, atau bukti duplikat akan ditolak.</li>
              <li><strong>Klaim &amp; Transfer On-Chain:</strong> Klaim bergantung pada verifikasi dompet, batas minimum klaim, serta konfirmasi transaksi di jaringan BNB Smart Chain.</li>
              <li><strong>Perubahan Program:</strong> Pengelola yayasan berhak menyesuaikan alokasi bobot atau menghentikan sementara program demi menjaga keberlanjutan ekosistem.</li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};

export default BamboonomicDashboardPage;
