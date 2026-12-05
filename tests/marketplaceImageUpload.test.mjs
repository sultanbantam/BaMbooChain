import test from 'node:test';
import assert from 'node:assert/strict';

const SAFE_LOCAL_IMAGE_PATTERN = /^(\.?\/)?gambar\/[a-zA-Z0-9_.\-/ %]+$/;

function isPermanentProductImageUrl(imgStr) {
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

function sanitizeProductImagesForStorage({ img, image, images } = {}) {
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
      throw new Error('BLOB_URL_NOT_ALLOWED');
    }
  }
  const validImages = [...new Set(candidates.filter((url) => isPermanentProductImageUrl(url)))];
  return {
    img: validImages[0] || '',
    image: validImages[0] || '',
    images: validImages,
  };
}

test('isPermanentProductImageUrl rejects blob:, fakepath, http:// and accepts HTTPS, data URI, and local gambar/', () => {
  assert.equal(isPermanentProductImageUrl('blob:https://www.bamboochain.id/3a991501'), false);
  assert.equal(isPermanentProductImageUrl('C:\\fakepath\\foto.jpg'), false);
  assert.equal(isPermanentProductImageUrl('http://example.com/a.jpg'), false);
  assert.equal(isPermanentProductImageUrl(''), false);
  assert.equal(isPermanentProductImageUrl('https://res.cloudinary.com/dsieguutz/image/upload/v1/a.jpg'), true);
  assert.equal(isPermanentProductImageUrl('https://firebasestorage.googleapis.com/v0/b/bamboochain-official/o/a.jpg?alt=media'), true);
  assert.equal(isPermanentProductImageUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
  assert.equal(isPermanentProductImageUrl('gambar/laminasi.png'), true);
});

test('sanitizeProductImagesForStorage rejects blob: URLs before Firestore write and preserves permanent URLs', () => {
  assert.throws(
    () =>
      sanitizeProductImagesForStorage({
        img: 'blob:https://www.bamboochain.id/f3d595ed-5518-45e8-ae42-8c2eee3fb3c0',
      }),
    /BLOB_URL_NOT_ALLOWED/
  );

  const clean = sanitizeProductImagesForStorage({
    img: 'https://firebasestorage.googleapis.com/v0/b/bamboochain-official/o/prod.jpg?alt=media',
    images: ['https://firebasestorage.googleapis.com/v0/b/bamboochain-official/o/prod.jpg?alt=media'],
  });
  assert.equal(clean.img.startsWith('https://'), true);
  assert.equal(clean.images.length, 1);
});

test('Catalog safeguard keeps Approved valid products visible and hides null-status and blob/missing products', () => {
  const sampleCatalog = [
    { id: 'approved_data', status: 'Approved', img: 'data:image/jpeg;base64,/9j/abc' },
    { id: 'approved_https', status: 'Approved', img: 'https://res.cloudinary.com/dsieguutz/image/upload/v1/a.jpg' },
    { id: 'needs_img_blob', status: 'Approved', img: 'blob:https://www.bamboochain.id/123' },
    { id: 'needs_img_null', status: 'Approved', img: null },
    { id: 'sedotan_null_status', status: null, img: 'data:image/jpeg;base64,/9j/def' },
  ];
  const visible = sampleCatalog.filter((p) => p.status === 'Approved' && isPermanentProductImageUrl(p.img));
  assert.deepEqual(
    visible.map((p) => p.id),
    ['approved_data', 'approved_https']
  );
});
