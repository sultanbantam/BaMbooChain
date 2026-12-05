import { getDownloadURL, ref, uploadBytes, uploadString } from 'firebase/storage';
import { storage } from '../firebase/config';

const SAFE_LOCAL_IMAGE_PATTERN = /^(\.?\/)?gambar\/[a-zA-Z0-9_.\-/ %]+$/;

export function isPermanentProductImageUrl(imgStr) {
  if (!imgStr || typeof imgStr !== 'string') return false;
  const trimmed = imgStr.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return false;
  const lower = trimmed.toLowerCase();
  if (lower.includes('fakepath')) return false;
  if (lower.startsWith('blob:') || lower.startsWith('file:') || lower.startsWith('javascript:')) {
    return false;
  }
  if (lower.startsWith('data:image/')) return true;
  if (lower.startsWith('https://')) return true;
  if (SAFE_LOCAL_IMAGE_PATTERN.test(trimmed)) return true;
  return false;
}

export function sanitizeProductImagesForStorage({ img, image, images } = {}) {
  const candidates = [];
  if (typeof img === 'string' && img.trim()) candidates.push(img.trim());
  if (typeof image === 'string' && image.trim()) candidates.push(image.trim());
  if (Array.isArray(images)) {
    for (const item of images) {
      if (typeof item === 'string' && item.trim()) candidates.push(item.trim());
    }
  }

  for (const url of candidates) {
    if (url.toLowerCase().startsWith('blob:')) {
      throw new Error(
        'BLOB_URL_NOT_ALLOWED: URL sementara (blob:) tidak diperbolehkan. Unggah gambar produk secara permanen terlebih dahulu.'
      );
    }
  }

  const validImages = [...new Set(candidates.filter((url) => isPermanentProductImageUrl(url)))];
  return {
    img: validImages[0] || '',
    image: validImages[0] || '',
    images: validImages,
  };
}

export async function uploadMarketplaceProductImage(
  input,
  {
    folder = 'marketplace_products',
    vendorId = 'merchant',
    storageInstance = storage,
    storageOps = { ref, uploadBytes, uploadString, getDownloadURL },
  } = {}
) {
  if (!input) {
    throw new Error('IMAGE_REQUIRED: Gambar produk tidak boleh kosong.');
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.toLowerCase().startsWith('blob:')) {
      throw new Error('BLOB_URL_NOT_ALLOWED: URL blob: tidak dapat disimpan ke Firestore.');
    }
    if (trimmed.toLowerCase().startsWith('https://') || SAFE_LOCAL_IMAGE_PATTERN.test(trimmed)) {
      return trimmed;
    }
    if (!trimmed.toLowerCase().startsWith('data:image/')) {
      throw new Error('INVALID_IMAGE_FORMAT: Format gambar harus berupa data URI atau URL HTTPS permanen.');
    }
  }

  const safeVendor = String(vendorId || 'merchant').replace(/[^a-zA-Z0-9_-]/g, '_');
  const objectPath = `${folder}/${safeVendor}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;

  if (storageInstance && storageOps?.ref && storageOps?.getDownloadURL) {
    try {
      const storageRef = storageOps.ref(storageInstance, objectPath);
      if (typeof input === 'string' && input.startsWith('data:image/')) {
        await storageOps.uploadString(storageRef, input, 'data_url');
      } else {
        await storageOps.uploadBytes(storageRef, input);
      }
      const downloadUrl = await storageOps.getDownloadURL(storageRef);
      if (isPermanentProductImageUrl(downloadUrl) && downloadUrl.startsWith('https://')) {
        return downloadUrl;
      }
    } catch (err) {
      console.warn('[MarketplaceImageUpload] Firebase Storage upload unavailable, using supported data URI fallback:', err?.message || err);
    }
  }

  if (typeof input === 'string' && input.startsWith('data:image/')) {
    return input;
  }

  throw new Error('IMAGE_UPLOAD_FAILED: Gagal mengunggah gambar ke Firebase Storage.');
}
