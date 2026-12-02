import { callServerAiChat } from '../services/aiClient';

export const fetchWanipiroAppraisal = async (payload, images = [], marketContext = "") => {
  const marketInstruction = marketContext 
    ? `\n\n--- DATA BURSA GLOBAL (REAL-TIME) ---\nBerikut adalah harga acuan bursa bambu saat ini di dunia nyata:\n${marketContext}\n\nGunakan data dan tren harga bursa (Live Feed) ini sebagai referensi utama Anda untuk menimbang dan memodifikasi harga estimasi agar relevan dengan denyut nadi pasar detik ini!`
    : "";

  const userContent = [
    { type: "text", text: `Lakukan penaksiran terhadap data JSON berikut beserta deskripsi spesifikasinya:\n\n${JSON.stringify(payload, null, 2)}${marketInstruction}` }
  ];

  // Batasi jumlah & ukuran Base64 gambar sebelum dikirim ke proxy server-side
  if (images && images.length > 0) {
    const boundedImages = images.slice(0, 4);
    for (const img of boundedImages) {
      if (typeof img === 'string' && img.length > 2_500_000) {
        throw new Error('Ukuran gambar melebihi batas maksimal (2.5MB) untuk penaksiran WaniPiro.');
      }
      userContent.push({
        type: "image_url",
        image_url: { url: img, detail: "low" }
      });
    }
  }

  const data = await callServerAiChat({
    feature: 'wanipiro',
    messages: [
      { role: "user", content: userContent }
    ]
  });

  return JSON.parse(data.content);
};
