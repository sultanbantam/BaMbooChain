import React from 'react';
import { useLanguage } from '../context/LanguageContext';

const TermsOfServicePage = () => {
  const { t } = useLanguage();
  return (
    <div style={{ paddingTop: '170px', minHeight: '100vh', background: 'var(--bg-secondary, #f8f9fa)', paddingBottom: '60px' }}>
      <div className="container" style={{ padding: '40px 24px', background: 'var(--bg-card, white)', borderRadius: '24px', boxShadow: '0 8px 30px rgba(0,0,0,0.05)', maxWidth: '800px', margin: '0 auto', border: '1px solid var(--border-color, #e9ecef)' }}>
        
        <h1 style={{ fontSize: '2.5rem', fontWeight: '900', marginBottom: '10px', color: 'var(--text-main)', letterSpacing: '-0.5px' }}>{t('tos_title')}</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '30px' }}>Terakhir diperbarui: 28 Mei 2026</p>
        
        <div style={{ fontSize: '1.05rem', color: 'var(--text-main)', lineHeight: '1.8', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          <section>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 'bold', marginBottom: '12px', color: 'var(--primary)' }}>1. Penerimaan Ketentuan</h2>
            <p style={{ margin: 0 }}>
              Dengan mengakses dan menggunakan aplikasi BaMbooChain (baik melalui browser biasa maupun melalui Pi Browser), Anda menyatakan setuju untuk terikat dan patuh terhadap Ketentuan Layanan ini. Jika Anda tidak menyetujui ketentuan ini, Anda disarankan untuk tidak melanjutkan akses ke situs atau aplikasi kami.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 'bold', marginBottom: '12px', color: 'var(--primary)' }}>2. Eksklusivitas Platform di Lingkungan Pi Browser</h2>
            <p style={{ margin: 0 }}>
              Ketika Anda mengakses aplikasi ini dari dalam **Pi Browser**, aplikasi ini tunduk sepenuhnya pada peraturan Enclosed Mainnet dari Pi Network. Anda sepakat bahwa di dalam lingkungan Pi Browser, segala bentuk pembayaran hanya akan menggunakan koin Pi dan autentikasi login hanya diizinkan melalui SDK resmi Pi Network. Segala fitur non-Pi seperti pembelian fiat (Rupiah) akan dinonaktifkan secara otomatis demi mematuhi aturan kepatuhan tim pengembang Pi Core.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 'bold', marginBottom: '12px', color: 'var(--primary)' }}>3. Tanggung Jawab Akun & Kunci Dompet</h2>
            <p style={{ margin: 0 }}>
              Keamanan passphrase dompet Pi Anda dan data otentikasi akun Anda adalah tanggung jawab pribadi Anda secara penuh. Kami tidak memiliki kendali atas kunci dompet Anda dan tidak bertanggung jawab atas hilangnya aset kripto atau koin Pi akibat kelalaian menjaga kerahasiaan kunci akses dompet Anda.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 'bold', marginBottom: '12px', color: 'var(--primary)' }}>4. Kebijakan Konsensus & Aturan Slashing Validator</h2>
            <p style={{ margin: 0 }}>
              Pengguna yang berpartisipasi sebagai Validator wajib melakukan verifikasi observasi data lapangan secara jujur berdasarkan bukti foto fisik. Anda menyetujui bahwa jika Anda terbukti secara sah melakukan manipulasi atau kecurangan dalam proses validasi, sistem konsensus DAO komunitas berhak melakukan pembekuan saldo jaminan (Slashing) dan mencabut hak akses Validator Anda secara permanen.
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.4rem', fontWeight: 'bold', marginBottom: '12px', color: 'var(--primary)' }}>5. Modifikasi Layanan & Batasan Tanggung Jawab</h2>
            <p style={{ margin: 0 }}>
              Yayasan Sabumi Nusantara Jaya berhak mengubah, memperbarui, atau menghentikan sebagian fitur aplikasi kapan saja tanpa pemberitahuan sebelumnya. Kami tidak bertanggung jawab atas kerugian finansial atau disfungsi blockchain yang disebabkan oleh kegagalan jaringan Pi Network, gangguan server Firebase, atau faktor keadaan darurat (force majeure) lainnya.
            </p>
          </section>

        </div>
      </div>
    </div>
  );
};

export default TermsOfServicePage;
