import React, { useState } from 'react';
import { CreditCard, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { startDirectIpaymuCheckout, startDirectMidtransCheckout } from '../services/paymentEngineClient';

export const MidtransCheckoutButton = ({
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1,
  label = 'Checkout Sekarang via Midtrans',
  style = {},
  compact = false
}) => {
  const { user, openAuthModal } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCheckout = async () => {
    setError('');
    if (!user) {
      if (typeof openAuthModal === 'function') openAuthModal('login');
      else setError('Silakan login terlebih dahulu untuk melanjutkan pembayaran.');
      return;
    }

    try {
      setLoading(true);
      const { checkout } = await startDirectMidtransCheckout({
        sourceModule,
        productId,
        sourceRecordId: sourceRecordId || productId,
        quantity
      });
      window.location.assign(checkout.redirectUrl);
    } catch (err) {
      setError(err?.message || 'Gagal memulai sesi pembayaran Midtrans.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: '6px', width: compact ? 'auto' : '100%' }}>
      <button
        type="button"
        onClick={handleCheckout}
        disabled={loading}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          padding: compact ? '10px 16px' : '12px 20px',
          borderRadius: '12px',
          border: 'none',
          background: 'linear-gradient(135deg, #047857, #059669)',
          color: '#ffffff',
          fontWeight: '700',
          fontSize: compact ? '0.85rem' : '0.95rem',
          cursor: loading ? 'wait' : 'pointer',
          opacity: loading ? 0.75 : 1,
          boxShadow: '0 4px 12px rgba(5, 150, 105, 0.25)',
          ...style
        }}
      >
        {loading ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
        <span>{loading ? 'Menghubungkan ke Midtrans...' : label}</span>
      </button>
      {error && (
        <span style={{ fontSize: '0.8rem', color: '#dc2626', fontWeight: '600' }}>
          {error}
        </span>
      )}
    </div>
  );
};

export const IpaymuCheckoutButton = ({
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1,
  returnPath = '/',
  label = 'Bayar via iPaymu (VA / QRIS / E-Wallet)',
  style = {},
  compact = false
}) => {
  const { user, openAuthModal } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCheckout = async () => {
    setError('');
    if (!user) {
      if (typeof openAuthModal === 'function') openAuthModal('login');
      else setError('Silakan login terlebih dahulu untuk melanjutkan pembayaran.');
      return;
    }

    try {
      setLoading(true);
      const { checkout } = await startDirectIpaymuCheckout({
        sourceModule,
        productId,
        sourceRecordId: sourceRecordId || productId,
        quantity,
        returnPath
      });
      window.location.assign(checkout.redirectUrl);
    } catch (err) {
      setError(err?.message || 'Gagal memulai sesi pembayaran iPaymu.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: '6px', width: compact ? 'auto' : '100%' }}>
      <button
        type="button"
        onClick={handleCheckout}
        disabled={loading}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
          padding: compact ? '10px 16px' : '12px 20px',
          borderRadius: '12px',
          border: 'none',
          background: 'linear-gradient(135deg, #1d4ed8, #2563eb)',
          color: '#ffffff',
          fontWeight: '700',
          fontSize: compact ? '0.85rem' : '0.95rem',
          cursor: loading ? 'wait' : 'pointer',
          opacity: loading ? 0.75 : 1,
          boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
          ...style
        }}
      >
        {loading ? <Loader2 size={16} className="animate-spin" /> : <CreditCard size={16} />}
        <span>{loading ? 'Menghubungkan ke iPaymu...' : label}</span>
      </button>
      {error && (
        <span style={{ fontSize: '0.8rem', color: '#dc2626', fontWeight: '600' }}>
          {error}
        </span>
      )}
    </div>
  );
};

export const IpaymuCheckoutCard = ({
  title,
  description,
  priceLabel,
  sourceModule,
  productId,
  sourceRecordId = null,
  quantity = 1,
  returnPath = '/',
  buttonLabel = 'Checkout Sekarang via iPaymu'
}) => {
  return (
    <div
      style={{
        background: 'var(--bg-card, #ffffff)',
        border: '1px solid var(--border-color, #e2e8f0)',
        borderRadius: '16px',
        padding: '20px 24px',
        boxShadow: '0 6px 20px rgba(0, 0, 0, 0.05)',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        margin: '20px 0'
      }}
    >
      <div style={{ flex: '1 1 280px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
          <ShieldCheck size={18} color="#059669" />
          <span style={{ fontSize: '0.75rem', fontWeight: '800', color: '#059669', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Pembayaran Resmi Midtrans &amp; iPaymu (VA • QRIS • E-Wallet • Kartu)
          </span>
        </div>
        <h3 style={{ margin: '0 0 4px', fontSize: '1.15rem', fontWeight: '800', color: 'var(--text-main, #0f172a)' }}>
          {title}
        </h3>
        {description && (
          <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted, #64748b)' }}>
            {description}
          </p>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '8px', minWidth: '250px' }}>
        {priceLabel && (
          <div style={{ fontSize: '1.1rem', fontWeight: '900', color: 'var(--primary, #15803d)' }}>
            {priceLabel}
          </div>
        )}
        <MidtransCheckoutButton
          sourceModule={sourceModule}
          productId={productId}
          sourceRecordId={sourceRecordId}
          quantity={quantity}
          label="Checkout Sekarang via Midtrans"
        />
        <IpaymuCheckoutButton
          sourceModule={sourceModule}
          productId={productId}
          sourceRecordId={sourceRecordId}
          quantity={quantity}
          returnPath={returnPath}
          label={buttonLabel}
        />
      </div>
    </div>
  );
};

export default IpaymuCheckoutButton;
