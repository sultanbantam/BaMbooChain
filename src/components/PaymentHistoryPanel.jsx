import React, { useEffect, useState } from 'react';
import { RefreshCw, Globe } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../firebase/config';
import {
  captureEnginePayPalOrder,
  fetchAvailablePaymentChannels,
  fetchEngineOrderStatus,
  fetchUserPaymentOrders
} from '../services/paymentEngineClient';
import PayPalCheckoutModal from './PayPalCheckoutModal';

const STATUS_STYLE = {
  PAID: { bg: '#ebfbee', color: '#2b8a3e', label: 'LUNAS (PAID)' },
  PENDING: { bg: '#fff9db', color: '#e67700', label: 'MENUNGGU PEMBAYARAN' },
  CREATED: { bg: '#f1f3f5', color: '#495057', label: 'DIBUAT' },
  FAILED: { bg: '#fff5f5', color: '#c92a2a', label: 'GAGAL' },
  EXPIRED: { bg: '#fff5f5', color: '#868996', label: 'KEDALUWARSA' },
  CANCELLED: { bg: '#f8f9fa', color: '#868996', label: 'DIBATALKAN' },
  REFUNDED: { bg: '#edf2ff', color: '#364fc7', label: 'REFUNDED' },
  PARTIALLY_REFUNDED: { bg: '#edf2ff', color: '#364fc7', label: 'REFUND SEBAGIAN' }
};

export default function PaymentHistoryPanel({
  sourceModule = null,
  title = 'Riwayat Pembayaran',
  excludeOrderIds = []
}) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [returnStatus, setReturnStatus] = useState(null);
  const [channelInfo, setChannelInfo] = useState(null);
  const [paypalOrderIdForModal, setPaypalOrderIdForModal] = useState(null);
  const [error, setError] = useState('');
  const [currentUid, setCurrentUid] = useState(() => auth?.currentUser?.uid || null);

  useEffect(() => {
    if (!auth) return undefined;
    return onAuthStateChanged(auth, (fbUser) => {
      setCurrentUid(fbUser?.uid || null);
    });
  }, []);

  const loadOrders = async () => {
    if (!auth?.currentUser) return;
    setLoading(true);
    setError('');
    try {
      const list = await fetchUserPaymentOrders(30);
      const excluded = new Set((excludeOrderIds || []).map(String));
      const seen = new Set();
      const filtered = [];
      for (const o of list) {
        if (!o?.orderId || seen.has(o.orderId) || excluded.has(o.orderId)) continue;
        if (sourceModule && o.sourceModule !== sourceModule) continue;
        seen.add(o.orderId);
        filtered.push(o);
      }
      setOrders(filtered);
    } catch (err) {
      setError(err.message || 'Gagal memuat riwayat transaksi.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAvailablePaymentChannels()
      .then((info) => setChannelInfo(info))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const hashQueryIdx = window.location.hash.indexOf('?');
    const hashParams = hashQueryIdx !== -1 ? new URLSearchParams(window.location.hash.slice(hashQueryIdx + 1)) : null;
    const searchParams = new URLSearchParams(window.location.search);
    const getParam = (key) => hashParams?.get(key) || searchParams.get(key);

    const paymentOrderId = getParam('paymentOrderId');
    const provider = getParam('provider');
    const paypalStatus = getParam('paypalStatus');
    const token = getParam('token');

    if (paymentOrderId && provider === 'paypal' && paypalStatus === 'approved' && auth?.currentUser) {
      captureEnginePayPalOrder({ orderId: paymentOrderId, paypalOrderId: token || null })
        .then((res) => {
          setReturnStatus(res);
          loadOrders();
        })
        .catch((err) => {
          setError(err.message || 'Gagal memverifikasi pembayaran PayPal.');
          loadOrders();
        });
    } else if (paymentOrderId && auth?.currentUser) {
      fetchEngineOrderStatus(paymentOrderId)
        .then((res) => {
          setReturnStatus(res);
          loadOrders();
        })
        .catch(() => {});
    } else if (auth?.currentUser) {
      loadOrders();
    }
  }, [sourceModule, currentUid, excludeOrderIds?.length]);

  const dokuProvider = channelInfo?.providers?.doku;
  const duitkuProvider = channelInfo?.providers?.duitku;
  const paypalProvider = channelInfo?.providers?.paypal;

  const channelNotice = channelInfo ? (
    <div style={{ padding: '12px 14px', borderRadius: '12px', marginBottom: auth?.currentUser ? '14px' : '0', background: (channelInfo.checkoutAvailable || duitkuProvider?.available || paypalProvider?.available) ? '#f0fdf4' : '#fff9db', border: `1px solid ${(channelInfo.checkoutAvailable || duitkuProvider?.available || paypalProvider?.available) ? '#bbf7d0' : '#ffe066'}`, fontSize: '0.82rem', color: '#1e293b' }}>
      <div style={{ fontWeight: 700, marginBottom: '4px' }}>Metode Pembayaran Tersedia:</div>
      {dokuProvider?.available ? (
        <div>• <strong>DOKU — Indonesia Payment ({dokuProvider.environment === 'sandbox' ? 'Sandbox' : 'Production'}):</strong> {dokuProvider.activeChannels.map((c) => c.label).join(', ')}</div>
      ) : (
        <div style={{ color: '#64748b' }}>• <strong>DOKU — Indonesia Payment:</strong> Sedang dalam proses aktivasi</div>
      )}
      {duitkuProvider?.available ? (
        <div>• <strong>Duitku — Indonesia Payment ({duitkuProvider.environment === 'production' ? 'Production' : 'Sandbox'}, IDR):</strong> Virtual Account, QRIS & E-Wallet</div>
      ) : (
        <div style={{ color: '#64748b' }}>• <strong>Duitku — Indonesia Payment:</strong> Sedang dalam proses aktivasi</div>
      )}
      {paypalProvider?.available ? (
        <div>• <strong>PayPal — International Payment ({paypalProvider.environment === 'live' ? 'Live' : 'Sandbox'}, USD):</strong> Tersedia dengan kurs pasar USD/IDR</div>
      ) : (
        <div style={{ color: '#64748b' }}>• <strong>PayPal — International Payment:</strong> Sedang dalam proses aktivasi</div>
      )}
    </div>
  ) : null;

  if (!auth?.currentUser) {
    return channelNotice ? <div style={{ marginTop: '24px' }}>{channelNotice}</div> : null;
  }

  return (
    <div style={{ background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border-color, #e2e8f0)', borderRadius: '16px', padding: '18px', marginTop: '24px' }}>
      {channelNotice}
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
            const isPayPal = o.provider === 'paypal';
            const canPayWithPayPal = paypalProvider?.available && (o.paymentStatus === 'CREATED' || o.paymentStatus === 'PENDING');
            return (
              <div key={o.orderId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-color, #e2e8f0)', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                    {o.productName} <span style={{ fontSize: '0.72rem', color: '#64748b' }}>({String(o.provider || 'doku').toUpperCase()})</span>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted, #64748b)' }}>
                    {o.orderNumber || o.orderId}
                    {(o.createdAt || o.paidAt) ? ` • ${new Date(o.createdAt || o.paidAt).toLocaleString('id-ID')}` : ''}
                    {' '}• Rp {Number(o.amountIdr || 0).toLocaleString('id-ID')}
                    {isPayPal && o.fxSnapshot?.usdAmountString && (
                      <> • <strong>${o.fxSnapshot.usdAmountString} USD</strong> (Kurs: Rp {Number(o.fxSnapshot.exchangeRate || 0).toLocaleString('id-ID')}, {o.fxSnapshot.fxProvider})</>
                    )}
                  </div>
                  {isPayPal && (
                    <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                      PayPal Order: {o.paypalOrderId || '-'} • Capture: {o.paypalCaptureId || '-'}
                      {o.captureTimestamp ? ` • Captured: ${new Date(o.captureTimestamp).toLocaleString('id-ID')}` : ''}
                      {o.refundStatus ? ` • Refund: ${o.refundStatus}` : ''}
                    </div>
                  )}
                  {o.provider === 'duitku' && o.duitkuReference && (
                    <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '2px' }}>
                      Duitku Ref: {o.duitkuReference}{o.duitkuPaymentCode ? ` • Channel: ${o.duitkuPaymentCode}` : ''}
                    </div>
                  )}
                  {(o.shippingMethod && o.shippingMethod !== 'pickup') || o.waybillId ? (
                    <div style={{ fontSize: '0.72rem', color: '#475569', marginTop: '2px' }}>
                      Pengiriman: {o.shippingMethod || '-'} (Ongkir: Rp {Number(o.shippingCostIdr || 0).toLocaleString('id-ID')})
                      {o.shippingStatus ? ` • Status: ${o.shippingStatus}` : ''}
                      {o.waybillId ? ` • Resi: ${o.waybillId}` : ''}
                      {o.trackingUrl && (
                        <> • <a href={o.trackingUrl} target="_blank" rel="noreferrer" style={{ color: '#0b7285', fontWeight: 600 }}>Lacak</a></>
                      )}
                    </div>
                  ) : null}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {canPayWithPayPal && (
                    <button
                      type="button"
                      onClick={() => setPaypalOrderIdForModal(o.orderId)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '999px', border: '1px solid #0070ba', background: '#e7f5ff', color: '#0070ba', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                    >
                      <Globe size={12} /> PayPal (USD)
                    </button>
                  )}
                  <span style={{ padding: '4px 10px', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700, background: st.bg, color: st.color }}>
                    {st.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PayPalCheckoutModal
        isOpen={Boolean(paypalOrderIdForModal)}
        onClose={() => setPaypalOrderIdForModal(null)}
        orderId={paypalOrderIdForModal}
        returnPath={window.location.pathname}
      />
    </div>
  );
}
