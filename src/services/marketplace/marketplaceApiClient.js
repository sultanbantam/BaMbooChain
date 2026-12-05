import { auth } from '../../firebase/config';
import { createMarketplaceApi, resolveMarketplaceApiBaseUrl } from './marketplaceApi';

const baseUrl = resolveMarketplaceApiBaseUrl({
  configuredBaseUrl: import.meta.env.VITE_MARKETPLACE_API_BASE_URL,
  isDevelopment: import.meta.env.DEV
});

export const marketplaceApi = createMarketplaceApi({
  baseUrl,
  getIdToken: async () => {
    const currentUser = auth.currentUser;
    return currentUser ? currentUser.getIdToken() : null;
  }
});
