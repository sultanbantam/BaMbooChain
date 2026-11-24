import React, { useEffect, useState } from 'react';
import { Check, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { formatMicroBmc } from '../../services/bamboonomic/bamboonomicCore';
import {
  adminApprovePayout,
  adminReverseLedger,
  adminUpdateAllocation,
  adminVerifyEvent,
  fetchAdminBamboonomicData
} from '../../services/bamboonomic/bamboonomicService';

const BamboonomicAdminPanel = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      setData(await fetchAdminBamboonomicData());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleVerify = async (eventId, approved) => {
    try {
      await adminVerifyEvent({ eventId, approved, reason: approved ? 'Verified by admin' : 'Rejected by admin' });
      setStatusMsg(`✅ Event ${eventId} -> ${approved ? 'VERIFIED' : 'REJECTED'}`);
      await load();
    } catch (err) {
      setStatusMsg(`⚠️ ${err.message}`);
    }
  };

  const handleApprovePayout = async (claimId) => {
    try {
      await adminApprovePayout({ claimId });
      setStatusMsg(`✅ Payout klaim ${claimId} diproses (Test/Treasury Queue).`);
      await load();
    } catch (err) {
      setStatusMsg(`⚠️ ${err.message}`);
    }
  };

  const handleWeightAdjust = async (activityType, currentBps) => {
    const nextBps = window.prompt(`Masukkan bobot baru (basis points, 100 = 1%) untuk ${activityType}:`, String(currentBps));
    if (!nextBps) return;
    try {
      await adminUpdateAllocation({ activityType, weightBps: Number(nextBps), reason: 'Admin allocation update' });
      setStatusMsg(`✅ Alokasi ${activityType} diperbarui.`);
      await load();
    } catch (err) {
      setStatusMsg(`⚠️ ${err.message}`);
    }
  };

  const handleReverseLedger = async (ledgerId) => {
    const reason = window.prompt(`Alasan pembatalan (reversal) entri ledger ${ledgerId}:`, 'Fraud / duplicate evidence');
    if (!reason) return;
    try {
      await adminReverseLedger({ ledgerId, reason });
      setStatusMsg(`✅ Entri ledger ${ledgerId} dibatalkan (REVERSAL).`);
      await load();
    } catch (err) {
      setStatusMsg(`⚠️ ${err.message}`);
    }
  };

  if (loading || !data) {
    return <div style={{ padding: '20px', color: 'var(--text-muted)' }}>Memuat data Bamboonomic Admin...</div>;
  }

  const pendingEvents = data.events.filter((e) => e.status === 'PENDING_REVIEW');
  const pendingClaims = data.claims.filter((c) => c.status === 'PENDING');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
        <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-main)' }}>
          <ShieldCheck size={20} color="#059669" /> Tata Kelola Bamboonomic (Budget, Verifikasi &amp; Audit)
        </h3>
        <button type="button" onClick={load} style={{ padding: '6px 12px', borderRadius: '8px', border: '1px solid var(--border-color)', background: 'var(--bg-secondary)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {statusMsg && <div style={{ padding: '10px 14px', borderRadius: '10px', background: 'rgba(16,185,129,0.12)', fontWeight: '700', fontSize: '0.84rem' }}>{statusMsg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
        <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--text-muted)' }}>ANGGARAN PERIODE</div>
          <div style={{ fontSize: '1.25rem', fontWeight: '900', color: '#059669' }}>{formatMicroBmc(data.program.total_budget_micro_bmc)} BMC</div>
        </div>
        <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--text-muted)' }}>TERPAKAI</div>
          <div style={{ fontSize: '1.25rem', fontWeight: '900', color: '#0284c7' }}>{formatMicroBmc(data.program.spent_budget_micro_bmc)} BMC</div>
        </div>
        <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--text-muted)' }}>ANTRIAN VERIFIKASI</div>
          <div style={{ fontSize: '1.25rem', fontWeight: '900', color: '#d97706' }}>{pendingEvents.length} Event</div>
        </div>
        <div style={{ padding: '14px', borderRadius: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
          <div style={{ fontSize: '0.72rem', fontWeight: '800', color: 'var(--text-muted)' }}>ANTRIAN PAYOUT</div>
          <div style={{ fontSize: '1.25rem', fontWeight: '900', color: '#7c3aed' }}>{pendingClaims.length} Klaim</div>
        </div>
      </div>

      {/* EVIDENCE REVIEW */}
      <div style={{ padding: '16px', borderRadius: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
        <h4 style={{ margin: '0 0 10px' }}>Tinjauan Bukti Kontribusi ({pendingEvents.length})</h4>
        {pendingEvents.length === 0 ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Tidak ada event menunggu verifikasi.</div>
        ) : (
          pendingEvents.map((ev) => (
            <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--border-color)', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <strong>{ev.activity_type}</strong> • User: {ev.user_id} • Ref: {ev.source_record_id}
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button type="button" onClick={() => handleVerify(ev.id, true)} style={{ background: '#10b981', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Check size={14} /> Setujui
                </button>
                <button type="button" onClick={() => handleVerify(ev.id, false)} style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '6px 10px', borderRadius: '8px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <X size={14} /> Tolak
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* PAYOUT QUEUE */}
      <div style={{ padding: '16px', borderRadius: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
        <h4 style={{ margin: '0 0 6px' }}>Antrian Payout Klaim ({pendingClaims.length})</h4>
        <div style={{ fontSize: '0.78rem', color: '#b45309', background: 'rgba(245,158,11,0.12)', padding: '8px 12px', borderRadius: '8px', marginBottom: '10px', fontWeight: '700' }}>
          ⚠️ Stage 2 On-Chain Payout Dinonaktifkan (`ONCHAIN_PAYOUT_DISABLED`) — Treasury Signer belum aktif. Tidak ada payout mock yang dapat disetujui sebagai transaksi berhasil.
        </div>
        {pendingClaims.length === 0 ? (
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>Tidak ada klaim menunggu persetujuan Treasury.</div>
        ) : (
          pendingClaims.map((c) => (
            <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--border-color)', gap: '10px' }}>
              <div>
                <strong>#{c.id}</strong> • {formatMicroBmc(c.amount_micro_bmc)} BMC → <code>{c.wallet_address}</code>
              </div>
              <button
                type="button"
                disabled
                title="ONCHAIN_PAYOUT_DISABLED: Stage 2 Treasury Signer belum aktif"
                style={{ background: '#94a3b8', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: '8px', cursor: 'not-allowed' }}
              >
                Payout On-Chain Nonaktif (Stage 2)
              </button>
            </div>
          ))
        )}
      </div>

      {/* 17 CATEGORY ALLOCATIONS */}
      <div style={{ padding: '16px', borderRadius: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
        <h4 style={{ margin: '0 0 10px' }}>Alokasi 17 Kategori Aktivitas</h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '8px' }}>
          {data.activityTypes.map((act) => (
            <div key={act.id} style={{ padding: '8px 10px', borderRadius: '10px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
              <span><strong>{act.id}</strong> ({(act.weight_bps / 100).toFixed(0)}%) — {act.name}</span>
              <button type="button" onClick={() => handleWeightAdjust(act.id, act.weight_bps)} style={{ fontSize: '0.72rem', padding: '4px 8px', borderRadius: '6px', border: '1px solid var(--border-color)', cursor: 'pointer' }}>
                Ubah
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* LEDGER & REVERSAL */}
      <div style={{ padding: '16px', borderRadius: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
        <h4 style={{ margin: '0 0 10px' }}>Buku Besar Reward &amp; Reversal ({(data.ledger || []).length})</h4>
        {(data.ledger || []).slice(0, 15).map((l) => (
          <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid var(--border-color)', fontSize: '0.8rem', gap: '8px', flexWrap: 'wrap' }}>
            <span>
              <strong>{l.entry_type}</strong> • {l.activity_type} • {formatMicroBmc(l.amount_micro_bmc)} BMC • User: {l.user_id}
            </span>
            {l.entry_type === 'CREDIT' && l.status === 'APPROVED' && (
              <button type="button" onClick={() => handleReverseLedger(l.id)} style={{ fontSize: '0.72rem', padding: '4px 8px', borderRadius: '6px', border: '1px solid #ef4444', color: '#dc2626', background: 'transparent', cursor: 'pointer' }}>
                Batalkan (Reverse)
              </button>
            )}
          </div>
        ))}
      </div>

      {/* AUDIT LOGS */}
      <div style={{ padding: '16px', borderRadius: '16px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)' }}>
        <h4 style={{ margin: '0 0 10px' }}>Audit Log Terbaru ({data.auditLogs.length})</h4>
        {data.auditLogs.slice(0, 10).map((log) => (
          <div key={log.id} style={{ fontSize: '0.78rem', padding: '6px 0', borderBottom: '1px solid var(--border-color)' }}>
            <strong>[{log.action}]</strong> {log.target_id} oleh {log.admin_id} ({log.admin_role}) — {log.reason}
          </div>
        ))}
      </div>
    </div>
  );
};

export default BamboonomicAdminPanel;
