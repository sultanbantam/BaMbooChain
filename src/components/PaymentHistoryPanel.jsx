import React, { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, Clock, XCircle, ExternalLink } from 'lucide-react';
import { auth } from '../firebase/config';
import { fetchEngineOrderStatus, fetchUserPaymentOrders } from '../services/paymentEngineClient';

const STATUS_STYLE = {
  PAID: { bg: '#ebfbee', color: '#2b8a3e', label: 'LUNAS (PAID)' },
  PENDING: { bg: '#fff9db', color: '#e67700', label: 'MENUNGGU PEMBAYARAN' },
  CREATED: { bg: '#f1f3f5', color: '#495057', label: 'DIBUAT' },
  FAILED: { bg: '#fff5f5', color: '#c92a2a', label: 'GAGAL' },
  EXPIRED: { bg: '#fff5f5', color: '#868e96', label: 'KEDALUWARSA' },
  CANCELLED: { bg: '#f8f9fa', color: '#868e96', label: 'DIBATALKAN' }
};

export default function PaymentHistoryPanel({ sourceModule = null, title = 'Riwayat Pembayaran DOKU' }) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [returnStatus, setReturnStatus] = useState(null);
  const [error, setError] = useState('');

  const loadOrders = async () => {
    if (!auth?.currentUser) return;
    setLoading(true);
    setError('');
    try {
      const list = await fetchUserPaymentOrders(30);
      setOrders(sourceModule ? list.filter((o) => o.sourceModule === sourceModule) : list);
    } catch (err) {
      setError(err.message || 'Gagal memuat riwayat transaksi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paymentOrderId = params.get('paymentOrderId');
    if (paymentOrderId && auth?.currentUser) {
      fetchEngineOrderStatus(paymentOrderId)
        .then((res) => {
          setReturnStatus(res);
          loadOrders();
        })
        .catch(() => {});
    } else if (auth?.currentUser) {
      loadOrders();
    }
  }, [sourceModule]);

  if (!auth?.currentUser) return null;

  return (
    <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '16px', padding: '18px', marginTop: '24px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
        <h4 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{title}</h4>
        <button
          type="button"
          onClick={loadOrders}
          disabled={loading}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '8px', border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: '0.8rem' }}
        >
          <RefreshCw size={14} /> {loading ? 'Memuat...' : 'Segarkan'}
        </button>
      </div>

      {returnStatus && (
        <div style={{ padding: '12px', borderRadius: '10px', marginBottom: '12px', background: returnStatus.paymentStatus === 'PAID' ? '#ebfbee' : '#fff9db', border: '1px solid #d0ebff', fontSize: '0.85rem' }}>
          <strong>Status Verifikasi Server ({returnStatus.orderNumber || returnStatus.orderId}):</strong>{' '}
          <span>{returnStatus.paymentStatus}</span> • Fulfillment: <strong>{returnStatus.fulfillmentStatus}</strong>
        </div>
      )}

      {error && <div style={{ color: '#c92a2a', fontSize: '0.85rem', marginBottom: '10px' }}>{error}</div>}

      {orders.length === 0 ? (
        <div style={{ color: 'var(--text-muted, #64748b)', fontSize: '0.85rem' }}>Belum ada riwayat transaksi terverifikasi pada modul ini.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {orders.slice(0, 8).map((o) => {
            const st = STATUS_STYLE[o.paymentStatus] || STATUS_STYLE.PENDING;
            return (
              <div key={o.orderId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color, #e2e8f0)', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{o.productName}</div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #64748b)' }}>
                    {o.orderNumber || o.orderId} • Rp {Number(o.amountIdr || 0).toLocaleString('id-ID')}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700, background: st.bg, color: st.color }}>
                    {st.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
