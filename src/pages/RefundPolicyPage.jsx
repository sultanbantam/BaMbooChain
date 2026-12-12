import React from 'react';
import { Link } from 'react-router-dom';
import BackButton from '../components/BackButton';
import { useLanguage } from '../context/LanguageContext';

const RefundPolicyPage = () => {
  const { language } = useLanguage();
  const isEn = language === 'en';

  return (
    <div style={{ paddingTop: '140px', minHeight: '100vh', background: 'var(--bg-secondary, #f8f9fa)', paddingBottom: '60px' }}>
      <div className="container" style={{ padding: '40px 24px', background: 'var(--bg-card, white)', borderRadius: '24px', boxShadow: '0 8px 30px rgba(0,0,0,0.05)', maxWidth: '850px', margin: '0 auto', border: '1px solid var(--border-color, #e9ecef)' }}>
        <div style={{ marginBottom: '20px' }}>
          <BackButton to="/" />
        </div>

        <h1 style={{ fontSize: '2.3rem', fontWeight: '900', marginBottom: '10px', color: 'var(--text-main)', letterSpacing: '-0.5px' }}>
          {isEn ? 'Refund Policy' : 'Kebijakan Pengembalian Dana (Refund Policy)'}
        </h1>
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '30px' }}>
          {isEn ? 'Last updated: December 12, 2026' : 'Terakhir diperbarui: 12 Desember 2026'}
        </p>

        <div style={{ fontSize: '1.02rem', color: 'var(--text-main)', lineHeight: '1.8', display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <section>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 'bold', marginBottom: '10px', color: 'var(--primary)' }}>
              {isEn ? '1. General Provisions' : '1. Ketentuan Umum'}
            </h2>
            <p style={{ margin: 0 }}>
              {isEn
                ? 'This Refund Policy governs requests for refunds and order cancellations on the BambooChain platform (website and mobile application) managed by Yayasan Sabumi Nusantara Jaya. By making a transaction on BambooChain, you agree to the terms below.'
                : 'Kebijakan Pengembalian Dana (Refund Policy) ini mengatur prosedur pengajuan pembatalan transaksi dan pengembalian dana pada platform BambooChain (website maupun aplikasi mobile) yang dikelola oleh Yayasan Sabumi Nusantara Jaya. Dengan melakukan transaksi di BambooChain, pengguna dianggap telah membaca dan menyetujui ketentuan ini.'}
            </p>
          </section>

          <section>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 'bold', marginBottom: '10px', color: 'var(--primary)' }}>
              {isEn ? '2. Marketplace Physical Products' : '2. Produk Fisik di Marketplace'}
            </h2>
            <p style={{ margin: '0 0 10px 0' }}>
              {isEn ? 'Refunds or replacements for physical bamboo products and merchandise are eligible under the following conditions:' : 'Pengajuan pengembalian dana atau penukaran barang untuk produk fisik di Marketplace BambooChain dapat dilakukan apabila:'}
            </p>
            <ul style={{ paddingLeft: '20px', margin: 0 }}>
              <li>{isEn ? 'The item received is damaged, defective, or does not match the order description.' : 'Barang yang diterima mengalami kerusakan, cacat produksi, atau tidak sesuai dengan pesanan.'}</li>
              <li>{isEn ? 'The order is cancelled by the seller or out of stock after payment is confirmed.' : 'Pesanan dibatalkan oleh penjual atau stok tidak tersedia setelah pembayaran terkonfirmasi.'}</li>
              <li>{isEn ? 'The request is submitted within 3x24 hours after the item is marked delivered, accompanied by unboxing photo/video evidence.' : 'Pengajuan dilakukan maksimal 3x24 jam setelah barang diterima, disertai bukti foto/video unboxing yang jelas.'}</li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 'bold', marginBottom: '10px', color: 'var(--primary)' }}>
              {isEn ? '3. Bookings, Events & Digital Services' : '3. Layanan Pemesanan (Booking), Acara & Layanan Digital'}
            </h2>
            <ul style={{ paddingLeft: '20px', margin: 0 }}>
              <li>{isEn ? 'Eco-park / tour / event bookings cancelled at least 48 hours before the scheduled date are eligible for a full or partial refund according to event terms.' : 'Pembatalan pemesanan kunjungan/acara (seperti Cibarani Eco Park atau agenda komunitas) minimal 48 jam sebelum jadwal berhak atas pengembalian dana sesuai ketentuan acara terkait.'}</li>
              <li>{isEn ? 'If an event or service is cancelled by the organizer due to force majeure or operational reasons, 100% of the paid amount will be refunded.' : 'Apabila acara atau layanan dibatalkan oleh pihak penyelenggara karena kondisi darurat (force majeure) atau kendala operasional, dana akan dikembalikan 100%.'}</li>
              <li>{isEn ? 'Digital products, completed consultations, or consumed digital credits/tokens cannot be refunded unless there is a verified duplicate charge or system error.' : 'Produk digital, layanan yang telah digunakan, atau transaksi yang mengalami kendala teknis berupa pendebitan ganda (double charge) akan diverifikasi dan dikembalikan sesuai nominal kelebihan bayar.'}</li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 'bold', marginBottom: '10px', color: 'var(--primary)' }}>
              {isEn ? '4. Refund Process & Timeline' : '4. Prosedur & Estimasi Waktu Pengembalian Dana'}
            </h2>
            <ul style={{ paddingLeft: '20px', margin: 0 }}>
              <li>{isEn ? 'Submit a refund request via email or WhatsApp below by including your Order ID / Transaction Reference, payment proof, and reason.' : 'Kirimkan permohonan pengembalian dana melalui Email atau WhatsApp resmi kami di bawah dengan menyertakan ID Pesanan / Referensi Transaksi, bukti pembayaran, dan alasan pengajuan.'}</li>
              <li>{isEn ? 'Our verification team will review your request within 1–3 business days.' : 'Tim verifikasi kami akan meninjau pengajuan dalam waktu 1–3 hari kerja.'}</li>
              <li>{isEn ? 'Approved refunds will be processed back to the original payment method or designated bank account within 3–7 business days (depending on the payment gateway/bank settlement).' : 'Dana yang disetujui akan dikembalikan ke metode pembayaran asal atau rekening bank tujuan dalam estimasi 3–7 hari kerja (menyesuaikan proses kliring bank/payment gateway).'}</li>
            </ul>
          </section>

          <section>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 'bold', marginBottom: '10px', color: 'var(--primary)' }}>
              {isEn ? '5. Official Contact for Refunds' : '5. Kontak Resmi Pengajuan Refund'}
            </h2>
            <p style={{ margin: '0 0 8px 0' }}>
              <strong>Yayasan Sabumi Nusantara Jaya (BambooChain)</strong>
            </p>
            <ul style={{ paddingLeft: '20px', margin: 0 }}>
              <li>Email: <a href="mailto:sabuminusantarajaya@gmail.com" style={{ color: 'var(--primary)' }}>sabuminusantarajaya@gmail.com</a></li>
              <li>WhatsApp / Telepon: <a href="https://wa.me/628174139994" target="_blank" rel="noreferrer" style={{ color: 'var(--primary)' }}>08174139994</a></li>
              <li>Alamat: Jl. Kelapa Dua Link. Cantilan RT. 001 RW. 009 Kel. Kagungan, Kec. Serang, Kota Serang, Banten</li>
              <li>Halaman Kontak: <Link to="/contact" style={{ color: 'var(--primary)' }}>https://www.bamboochain.id/#/contact</Link></li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
};

export default RefundPolicyPage;
