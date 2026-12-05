const DEFAULT_ORIGIN_POSTAL_CODE = '42111';
const DEFAULT_COURIERS = 'jne,jnt,sicepat,paxel,gojek,grab';

export function resolveBiteshipConfig(env = process.env) {
  const apiKey = String(env.BITESHIP_API_KEY || '').trim();
  const originPostalCode = String(env.BITESHIP_ORIGIN_POSTAL_CODE || DEFAULT_ORIGIN_POSTAL_CODE).trim();
  if (!apiKey) {
    return {
      configured: false,
      apiKey: null,
      originPostalCode,
      errorCode: 'BITESHIP_NOT_CONFIGURED'
    };
  }
  return {
    configured: true,
    apiKey,
    originPostalCode,
    errorCode: null
  };
}

export function validateIndonesianPostalCode(postalCode) {
  const clean = String(postalCode || '').trim();
  return /^\d{5}$/.test(clean) ? clean : null;
}

export function buildShippingItemsFromProducts({ items = [], productMap = new Map() } = {}) {
  return (Array.isArray(items) ? items : []).map((item) => {
    const pid = String(item?.productId || item?.id || '').trim();
    const qty = Math.max(1, Number(item?.quantity ?? item?.qty ?? 1) || 1);
    const prod = productMap.get(pid) || {};
    const weightGrams = Math.max(1, Number(prod.weightGrams ?? prod.weight ?? 1000) || 1000);
    const lengthCm = Math.max(1, Number(prod.lengthCm ?? prod.length ?? 10) || 10);
    const widthCm = Math.max(1, Number(prod.widthCm ?? prod.width ?? 10) || 10);
    const heightCm = Math.max(1, Number(prod.heightCm ?? prod.height ?? 10) || 10);
    const valueIdr = Math.max(1000, Number(prod.priceIdr ?? item?.value ?? 50000) || 50000);

    return {
      name: String(prod.name || item?.name || 'Produk BaMbooChain').slice(0, 120),
      description: String(prod.category || 'Pesanan Marketplace BaMbooChain').slice(0, 120),
      value: Math.round(valueIdr),
      length: Math.round(lengthCm),
      width: Math.round(widthCm),
      height: Math.round(heightCm),
      weight: Math.round(weightGrams),
      quantity: qty
    };
  });
}

export async function fetchBiteshipRates({
  apiKey,
  originPostalCode = DEFAULT_ORIGIN_POSTAL_CODE,
  destinationPostalCode,
  items = [],
  couriers = DEFAULT_COURIERS,
  fetchImpl = fetch
}) {
  if (!apiKey) {
    throw Object.assign(new Error('Layanan ongkos kirim Biteship belum dikonfigurasi pada server.'), {
      statusCode: 503,
      code: 'BITESHIP_NOT_CONFIGURED'
    });
  }

  const destPostal = validateIndonesianPostalCode(destinationPostalCode);
  if (!destPostal) {
    throw Object.assign(new Error('Kode pos tujuan harus berupa 5 digit angka yang valid.'), {
      statusCode: 422,
      code: 'INVALID_POSTAL_CODE'
    });
  }

  const originPostal = validateIndonesianPostalCode(originPostalCode) || DEFAULT_ORIGIN_POSTAL_CODE;
  const safeItems = Array.isArray(items) && items.length > 0
    ? items
    : buildShippingItemsFromProducts({ items: [{ name: 'Produk BaMbooChain', quantity: 1, value: 50000 }] });

  const response = await fetchImpl('https://api.biteship.com/v1/rates/couriers', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      origin_postal_code: originPostal,
      destination_postal_code: destPostal,
      couriers,
      items: safeItems
    })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    throw Object.assign(new Error(data.error || 'Gagal mengambil tarif pengiriman dari Biteship.'), {
      statusCode: response.status >= 400 ? response.status : 502,
      code: 'BITESHIP_RATES_FAILED'
    });
  }

  const pricing = (Array.isArray(data.pricing) ? data.pricing : []).map((p) => {
    const courierCode = String(p.courier_code || p.company || '').toLowerCase();
    const serviceCode = String(p.courier_service_code || p.type || '').toLowerCase();
    return {
      id: `${courierCode}_${serviceCode}`,
      courier_code: courierCode,
      courier_name: p.courier_name || courierCode.toUpperCase(),
      courier_service_code: serviceCode,
      courier_service_name: p.courier_service_name || serviceCode.toUpperCase(),
      duration: p.duration || p.shipment_duration_range || '-',
      price: Math.round(Number(p.price || 0))
    };
  }).filter((p) => p.courier_code && p.courier_service_code && Number.isFinite(p.price) && p.price >= 0);

  return { success: true, originPostalCode: originPostal, destinationPostalCode: destPostal, pricing };
}

export async function createBiteshipShipment({
  apiKey,
  order,
  origin = {},
  fetchImpl = fetch
}) {
  if (!apiKey) {
    throw Object.assign(new Error('Layanan pengiriman Biteship belum dikonfigurasi pada server.'), {
      statusCode: 503,
      code: 'BITESHIP_NOT_CONFIGURED'
    });
  }

  const addr = order?.shippingAddress || {};
  const destPostal = validateIndonesianPostalCode(addr.postalCode);
  if (!destPostal || !addr.recipientName || !addr.address) {
    throw Object.assign(new Error('Alamat pengiriman dan kode pos 5 digit harus lengkap untuk membuat pengiriman.'), {
      statusCode: 422,
      code: 'INVALID_SHIPPING_ADDRESS'
    });
  }

  const [courierCode, ...serviceParts] = String(order?.shippingMethod || '').split('_');
  const courierType = serviceParts.join('_');
  if (!courierCode || !courierType || courierCode === 'pickup') {
    throw Object.assign(new Error('Metode kurir pengiriman tidak valid untuk pembuatan resi.'), {
      statusCode: 422,
      code: 'INVALID_COURIER_METHOD'
    });
  }

  const payload = {
    shipper_contact_name: origin.contactName || 'Gudang Kurasi BaMbooChain YSNJ',
    shipper_contact_phone: origin.contactPhone || '081100000000',
    shipper_contact_email: origin.contactEmail || 'logistik@bamboochain.id',
    shipper_organization: 'Yayasan Sabumi Nusantara Jaya',
    origin_contact_name: origin.contactName || 'Gudang Kurasi BaMbooChain YSNJ',
    origin_contact_phone: origin.contactPhone || '081100000000',
    origin_address: origin.address || 'Hub Kurasi BaMbooChain, Serang, Banten',
    origin_postal_code: Number(origin.postalCode || DEFAULT_ORIGIN_POSTAL_CODE),
    destination_contact_name: String(addr.recipientName).slice(0, 100),
    destination_contact_phone: String(addr.phone || '081200000000').slice(0, 32),
    destination_contact_email: String(addr.email || 'pembeli@bamboochain.id').slice(0, 120),
    destination_address: `${addr.address}, ${addr.city || ''}`.trim().slice(0, 255),
    destination_postal_code: Number(destPostal),
    courier_company: courierCode,
    courier_type: courierType,
    delivery_type: 'now',
    reference_id: order.orderId,
    items: Array.isArray(order.shippingItems) && order.shippingItems.length > 0
      ? order.shippingItems
      : buildShippingItemsFromProducts({
          items: [{ name: order.productName, quantity: order.quantity || 1, value: order.subtotalIdr || order.totalIdr }]
        })
  };

  const response = await fetchImpl('https://api.biteship.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.id) {
    throw Object.assign(new Error(data.error || 'Gagal membuat pengiriman Biteship.'), {
      statusCode: response.status >= 400 ? response.status : 502,
      code: 'BITESHIP_SHIPMENT_FAILED'
    });
  }

  return {
    biteshipOrderId: data.id,
    waybillId: data.courier?.waybill_id || null,
    trackingUrl: data.courier?.link || null,
    courierCompany: data.courier?.company || courierCode,
    courierType: data.courier?.type || courierType,
    status: data.status || 'confirmed'
  };
}

export async function getBiteshipTracking({
  apiKey,
  biteshipTrackingId = null,
  waybillId = null,
  courierCode = null,
  fetchImpl = fetch
}) {
  if (!apiKey) {
    throw Object.assign(new Error('Layanan tracking Biteship belum dikonfigurasi pada server.'), {
      statusCode: 503,
      code: 'BITESHIP_NOT_CONFIGURED'
    });
  }

  let url = null;
  if (biteshipTrackingId) {
    url = `https://api.biteship.com/v1/trackings/${encodeURIComponent(biteshipTrackingId)}`;
  } else if (waybillId && courierCode) {
    url = `https://api.biteship.com/v1/trackings/${encodeURIComponent(waybillId)}/couriers/${encodeURIComponent(courierCode)}`;
  } else {
    throw Object.assign(new Error('Nomor resi atau ID tracking belum tersedia.'), {
      statusCode: 404,
      code: 'TRACKING_NOT_AVAILABLE'
    });
  }

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}` }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) {
    throw Object.assign(new Error(data.error || 'Gagal mengambil status tracking Biteship.'), {
      statusCode: response.status >= 400 ? response.status : 502,
      code: 'BITESHIP_TRACKING_FAILED'
    });
  }

  return {
    waybillId: data.waybill_id || waybillId || null,
    courierCode: data.courier?.company || courierCode || null,
    status: data.status || 'unknown',
    link: data.link || null,
    history: Array.isArray(data.history) ? data.history : []
  };
}
