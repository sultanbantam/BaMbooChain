import React, { useEffect, useState } from 'react';
import { RefreshCw, ExternalLink, X, Globe } from 'lucide-react';
import { requestEngineFxQuote, startEnginePayPalCheckout } from '../services/paymentEngineClient';

export default function PayPalCheckoutModal({ isOpen, onClose, orderId, returnPath = '/' }) {
  const [quote, setQuote] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadQuote = async () => {
    if (!orderId) return;
    setLoading(true);
    setError('');
    try {
      const q = await requestEngineFxQuote({ orderId });
      setQuote(q);
    } catch (err) {
      setError(err.message || 'Gagal memuat kurs USD/IDR terkini.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && orderId) {
      loadQuote();
    }
  }, [isOpen, orderId]);

  if (!isOpen || !orderId) return null;

  const handleApproveAndPay = async () => {
    if (!quote?.quoteId) return;
    setSubmitting(true);
    setError('');
    try {
      const res = await startEnginePayPalCheckout({ orderId, quoteId: quote.quoteId, returnPath });
      if (res?.redirectUrl) {
        window.location.assign(res.redirectUrl);
      }
    } catch (err) {
      setError(err.message || 'Gagal memulai checkout PayPal.');
      if (err.code === 'FX_QUOTE_EXPIRED') {
        await loadQuote();
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.72)', zIndex: 99000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <div style={{ background: 'var(--bg-card, #ffffff)', color: 'var(--text-main, #0f172a)', borderRadius: '20px', maxWidth: '460px', width: '100%', padding: '24px', border: '1px solid var(--border-color, #e2e8f0)', boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Globe size={22} color="#0070ba" />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 800 }}>PayPal — International Payment</h3>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted, #64748b)' }}>
            <X size={20} />
          </button>
        </div>

        {loading ? (
          <div style={{ padding: '24px', textAlign: 'center', fontSize: '0.9rem', color: 'var(--text-muted, #64748b)' }}>
            Mengambil kurs pasar USD/IDR terkini...
          </div>
        ) : quote ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.88rem', background: 'var(--bg-secondary, #f8fafc)', padding: '16px', borderRadius: '14px', border: '1px solid var(--border-color, #e2e8f0)', marginBottom: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Harga Asli (IDR):</span>
              <strong>Rp {Number(quote.originalIdrAmount || 0).toLocaleString('id-ID')}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Kurs Pasar USD/IDR:</span>
              <strong>1 USD = Rp {Number(quote.exchangeRate || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '1.05rem', color: '#0070ba', borderTop: '1px dashed #cbd5e1', paddingTop: '8px' }}>
              <span>Total Dibayar (USD):</span>
              <strong>${quote.usdAmountString} USD</strong>
            </div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-muted, #64748b)', marginTop: '4px' }}>
              <div><strong>Sumber Kurs:</strong> {quote.fxProviderLabel} ({quote.updateFrequency})</div>
              <div><strong>Pembaruan Kurs:</strong> {quote.providerTimestamp ? new Date(quote.providerTimestamp).toLocaleString('id-ID') : '-'}</div>
              <div><strong>Berlaku Hingga:</strong> {quote.quoteExpiresAt ? new Date(quote.quoteExpiresAt).toLocaleTimeString('id-ID') : '-'} • Biaya konversi tambahan: $0.00</div>
            </div>
          </div>
        ) : null}

        {error && <div style={{ color: '#c92a2a', fontSize: '0.84rem', marginBottom: '12px' }}>{error}</div>}

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            type="button"
            onClick={loadQuote}
            disabled={loading || submitting}
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '12px 14px', borderRadius: '12px', border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontWeight: 600 }}
          >
            <RefreshCw size={15} /> Perbarui Kurs
          </button>
          <button
            type="button"
            onClick={handleApproveAndPay}
            disabled={loading || submitting || !quote?.quoteId}
            style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '12px 16px', borderRadius: '12px', border: 'none', background: '#0070ba', color: 'white', cursor: 'pointer', fontWeight: 700 }}
          >
            {submitting ? 'Menghubungkan PayPal...' : <>Setujui ${quote?.usdAmountString || '0.00'} & Bayar PayPal <ExternalLink size={15} /></>}
          </button>
        </div>
      </div>
    </div>
  );
}
