import { callServerAiChat } from '../services/aiClient';

export const fetchDynamicCommodityPrice = async (keyword) => {
  try {
    const data = await callServerAiChat({
      feature: 'bursa',
      messages: [{ role: 'user', content: `Perkirakan harga dasar pasar saat ini (dalam Rupiah) untuk komoditas: "${keyword}"` }]
    });

    const resultStr = String(data.content || '').trim();
    // Bersihkan jika ada sisa markdown
    const jsonStr = resultStr.replace(/```json/g, '').replace(/```/g, '').trim();
    const resultObj = JSON.parse(jsonStr);
    
    // Normalisasi struktur untuk bursaData
    return {
      typeKey: keyword, // Gunakan keyword langsung sebagai nama komoditas
      price: resultObj.price || 15000,
      trend: resultObj.trend || "+0.0%",
      up: resultObj.up !== undefined ? resultObj.up : true
    };
  } catch (error) {
    console.error("Gagal mendapatkan harga komoditas dinamis:", error);
    // Fallback logis jika AI gagal
    return {
      typeKey: keyword,
      price: 15000,
      trend: "+0.1%",
      up: true
    };
  }
};
