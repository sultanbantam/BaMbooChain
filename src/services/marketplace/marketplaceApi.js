const DEFAULT_API_BASE_URL = 'https://api.bamboochain.id';
const PAGE_SIZE = 50;
const MAX_CATALOG_PAGES = 10;

export function resolveMarketplaceApiBaseUrl({ configuredBaseUrl, isDevelopment, productionDefault = DEFAULT_API_BASE_URL } = {}) {
  if (typeof configuredBaseUrl === 'string') return configuredBaseUrl;
  return isDevelopment ? '' : productionDefault;
}

export class MarketplaceApiError extends Error {
  constructor(code, message = 'Marketplace API request failed.', status = null) {
    super(message);
    this.name = 'MarketplaceApiError';
    this.code = code;
    this.status = status;
  }
}

function safeImage(value) {
  if (typeof value !== 'string' || value.trim() !== value || value.length > 2_000_000) return null;
  if (/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(value)) return value;
  if (/^https:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? value : null;
    } catch { return null; }
  }
  if (/^(?:\/?|\.\/)[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) && !value.startsWith('//') &&
      !value.includes('\\') && !value.split('/').some(part => part === '.' || part === '..')) return value;
  return null;
}

function cleanProduct(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      typeof input.id !== 'string' || !input.id.trim() || !Number.isFinite(input.priceIdr) || input.priceIdr < 0) return null;
  const product = { id: input.id, priceIdr: input.priceIdr };
  for (const field of ['name', 'nameKey', 'category', 'categoryKey', 'unit', 'unitKey', 'description', 'descKey', 'storyTelling', 'storyKey']) {
    product[field] = typeof input[field] === 'string' ? input[field] : null;
  }
  product.img = safeImage(input.img);
  product.image = safeImage(input.image);
  product.images = Array.isArray(input.images) ? input.images.slice(0, 5).map(safeImage).filter(Boolean) : [];
  product.specs = Array.isArray(input.specs) ? input.specs.filter(value => typeof value === 'string').slice(0, 50) : [];
  product.specKeys = Array.isArray(input.specKeys) ? input.specKeys.filter(value => typeof value === 'string').slice(0, 50) : [];
  product.publicStoreName = typeof input.publicStoreName === 'string' && input.publicStoreName.trim()
    ? input.publicStoreName.trim().slice(0, 160)
    : 'Penjual BaMbooChain';
  return product.img || product.image || product.images.length ? product : null;
}

function cleanOrder(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.id !== 'string' ||
      !Number.isSafeInteger(input.totalIdr) || input.totalIdr < 0 || !Array.isArray(input.items)) return null;
  const items = input.items.slice(0, 50).map(item => {
    if (!item || typeof item.productId !== 'string' || !Number.isSafeInteger(item.quantity) || item.quantity < 1) return null;
    return {
      productId: item.productId,
      name: typeof item.name === 'string' ? item.name.slice(0, 256) : null,
      quantity: item.quantity
    };
  });
  if (items.some(item => item === null)) return null;
  const timestamp = input.createdAt && Number.isSafeInteger(input.createdAt.seconds)
    ? { seconds: input.createdAt.seconds, nanoseconds: Number.isSafeInteger(input.createdAt.nanoseconds) ? input.createdAt.nanoseconds : 0 }
    : null;
  return {
    id: input.id,
    items,
    totalIdr: input.totalIdr,
    status: typeof input.status === 'string' ? input.status.slice(0, 64) : null,
    createdAt: timestamp
  };
}

function cleanStore(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.storeId !== 'string' ||
      !Number.isSafeInteger(input.recordVersion) || input.recordVersion < 1 || input.lifecycleStatus !== 'active') return null;
  const source = input.profile && typeof input.profile === 'object' && !Array.isArray(input.profile) ? input.profile : {};
  const profile = {};
  for (const field of ['shopName', 'description']) if (typeof source[field] === 'string') profile[field] = source[field];
  return { storeId: input.storeId, recordVersion: input.recordVersion, lifecycleStatus: input.lifecycleStatus, profile };
}

function requireIdempotencyKey(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._~-]{16,128}$/.test(value)) throw new MarketplaceApiError('IDEMPOTENCY_KEY_REQUIRED');
}

function cleanMutationResult(input, requiredFields = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || requiredFields.some(field => input[field] === undefined)) {
    throw new MarketplaceApiError('INVALID_RESPONSE');
  }
  return Object.fromEntries(requiredFields.map(field => [field, input[field]]));
}

export function createMarketplaceApi({
  baseUrl = DEFAULT_API_BASE_URL,
  fetchImpl = globalThis.fetch,
  getIdToken = async () => null,
  timeoutMs = 12_000
} = {}) {
  if (typeof fetchImpl !== 'function') throw new MarketplaceApiError('FETCH_UNAVAILABLE');
  const base = baseUrl.replace(/\/+$/, '');

  async function request(path, { authenticated = false, signal, method = 'GET', body, idempotencyKey } = {}) {
    const controller = new AbortController();
    const abortFromCaller = () => controller.abort(signal?.reason);
    if (signal?.aborted) abortFromCaller();
    else signal?.addEventListener('abort', abortFromCaller, { once: true });
    const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs);
    try {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (typeof idempotencyKey === 'string') headers['Idempotency-Key'] = idempotencyKey;
      if (authenticated) {
        const token = await getIdToken();
        if (typeof token !== 'string' || !token.trim()) throw new MarketplaceApiError('AUTH_REQUIRED', 'Sign in to view order history.');
        headers.Authorization = `Bearer ${token}`;
      }
      const response = await fetchImpl(`${base}${path}`, {
        method, headers, signal: controller.signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
      if (!response?.ok) throw new MarketplaceApiError('HTTP_ERROR', 'Marketplace API request failed.', response?.status ?? null);
      try { return await response.json(); }
      catch { throw new MarketplaceApiError('INVALID_RESPONSE'); }
    } catch (error) {
      if (error instanceof MarketplaceApiError) throw error;
      if (controller.signal.aborted) throw new MarketplaceApiError('REQUEST_ABORTED');
      throw new MarketplaceApiError('NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abortFromCaller);
    }
  }

  return Object.freeze({
    async listProducts({ signal } = {}) {
      const all = [];
      let totalPages = 1;
      for (let page = 1; page <= totalPages; page += 1) {
        if (page > MAX_CATALOG_PAGES) throw new MarketplaceApiError('CATALOG_LIMIT_EXCEEDED');
        const query = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
        const body = await request(`/api/v1/market/products?${query}`, { signal });
        if (!body || !Array.isArray(body.items) || !Number.isSafeInteger(body.totalPages) || body.totalPages < 0 || body.totalPages > MAX_CATALOG_PAGES) {
          throw new MarketplaceApiError('INVALID_RESPONSE');
        }
        totalPages = body.totalPages;
        all.push(...body.items.map(cleanProduct).filter(Boolean));
      }
      return all;
    },
    async listOrders({ signal } = {}) {
      const body = await request('/api/v1/market/orders', { authenticated: true, signal });
      if (!Array.isArray(body)) throw new MarketplaceApiError('INVALID_RESPONSE');
      return body.map(cleanOrder).filter(Boolean);
    },
    async getProduct(productId, { signal } = {}) {
      const body = await request(`/api/v1/market/products/${encodeURIComponent(productId)}`, { signal });
      return cleanProduct(body);
    },
    async listOwnStores({ signal } = {}) {
      const body = await request('/api/v1/market/stores', { authenticated: true, signal });
      if (!Array.isArray(body)) throw new MarketplaceApiError('INVALID_RESPONSE');
      return body.map(cleanStore).filter(Boolean);
    },
    async createStore({ profile, idempotencyKey, signal } = {}) {
      requireIdempotencyKey(idempotencyKey);
      const allowed = ['shopName', 'description'];
      if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
          Object.keys(profile).some(field => !allowed.includes(field))) throw new MarketplaceApiError('INVALID_STORE_REQUEST');
      const body = await request('/api/v1/market/stores', { authenticated: true, method: 'POST', idempotencyKey, signal, body: { profile } });
      const store = cleanStore(body);
      if (!store) throw new MarketplaceApiError('INVALID_RESPONSE');
      return store;
    },
    async updateStoreProfile({ storeId, expectedRecordVersion, set, idempotencyKey, signal } = {}) {
      requireIdempotencyKey(idempotencyKey);
      if (typeof storeId !== 'string' || !Number.isSafeInteger(expectedRecordVersion) || expectedRecordVersion < 1 ||
          !set || typeof set !== 'object' || Array.isArray(set) || Object.keys(set).some(field => !['shopName', 'description'].includes(field))) {
        throw new MarketplaceApiError('INVALID_STORE_REQUEST');
      }
      const body = await request(`/api/v1/market/stores/${encodeURIComponent(storeId)}/profile`, {
        authenticated: true, method: 'PATCH', idempotencyKey, signal, body: { expectedRecordVersion, set }
      });
      const store = cleanStore(body);
      if (!store) throw new MarketplaceApiError('INVALID_RESPONSE');
      return store;
    },
    async createProduct({ storeId, product, idempotencyKey, signal } = {}) {
      requireIdempotencyKey(idempotencyKey);
      if (typeof storeId !== 'string' || !product || typeof product !== 'object' || Array.isArray(product)) {
        throw new MarketplaceApiError('INVALID_PRODUCT_REQUEST');
      }
      const body = await request('/api/v1/market/products', {
        authenticated: true, method: 'POST', idempotencyKey, signal, body: { storeId, product }
      });
      return cleanMutationResult(body, ['id', 'status']);
    },
    async updateProduct({ productId, expectedRecordVersion, changes, idempotencyKey, signal } = {}) {
      requireIdempotencyKey(idempotencyKey);
      if (typeof productId !== 'string' || !Number.isSafeInteger(expectedRecordVersion) || expectedRecordVersion < 1 ||
          !changes || typeof changes !== 'object' || Array.isArray(changes)) throw new MarketplaceApiError('INVALID_PRODUCT_REQUEST');
      const body = await request(`/api/v1/market/products/${encodeURIComponent(productId)}`, {
        authenticated: true, method: 'PUT', idempotencyKey, signal, body: { ...changes, expectedRecordVersion }
      });
      return cleanMutationResult(body, ['id', 'updated']);
    },
    async archiveProduct({ productId, expectedRecordVersion, idempotencyKey, signal } = {}) {
      requireIdempotencyKey(idempotencyKey);
      if (typeof productId !== 'string' || !Number.isSafeInteger(expectedRecordVersion) || expectedRecordVersion < 1) {
        throw new MarketplaceApiError('INVALID_PRODUCT_REQUEST');
      }
      const body = await request(`/api/v1/market/products/${encodeURIComponent(productId)}`, {
        authenticated: true, method: 'DELETE', idempotencyKey, signal, body: { expectedRecordVersion }
      });
      return cleanMutationResult(body, ['id', 'archived']);
    },
    async createOrder({ items, shippingAddress, idempotencyKey, signal } = {}) {
      if (!Array.isArray(items) || !items.length || items.length > 50) {
        throw new MarketplaceApiError('INVALID_ORDER_REQUEST');
      }
      requireIdempotencyKey(idempotencyKey);
      const safeItems = items.map(item => {
        if (!item || typeof item.productId !== 'string' || !Number.isSafeInteger(item.quantity) || item.quantity < 1) {
          throw new MarketplaceApiError('INVALID_ORDER_REQUEST');
        }
        return { productId: item.productId, quantity: item.quantity };
      });
      const allowedAddressFields = ['recipientName', 'phone', 'address', 'city', 'province', 'postalCode', 'country'];
      if (!shippingAddress || typeof shippingAddress !== 'object' || Array.isArray(shippingAddress) ||
          Object.keys(shippingAddress).some(field => !allowedAddressFields.includes(field)) ||
          ['recipientName', 'phone', 'address'].some(field => typeof shippingAddress[field] !== 'string' || !shippingAddress[field].trim())) {
        throw new MarketplaceApiError('INVALID_ORDER_REQUEST');
      }
      const safeAddress = Object.fromEntries(Object.entries(shippingAddress)
        .filter(([field, value]) => allowedAddressFields.includes(field) && typeof value === 'string')
        .map(([field, value]) => [field, value.trim()]));
      const result = await request('/api/v1/market/orders', {
        authenticated: true, method: 'POST', idempotencyKey, signal,
        body: { items: safeItems, shippingAddress: safeAddress }
      });
      if (!result || typeof result.id !== 'string' || !Number.isSafeInteger(result.totalIdr) || result.totalIdr < 0 ||
          result.currency !== 'IDR' || result.orderState !== 'submitted' || result.paymentState !== 'not_started') {
        throw new MarketplaceApiError('INVALID_ORDER_RESPONSE');
      }
      return { id: result.id, totalIdr: result.totalIdr, currency: result.currency,
        orderState: result.orderState, paymentState: result.paymentState };
    }
  });
}
