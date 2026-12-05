import { auth } from '../firebase/config';

/**
 * Authenticated client helper for server-side OpenAI proxy (/api/ai/chat).
 * Never stores or transmits any OpenAI API key in the browser.
 */
export const callServerAiChat = async ({ feature, messages, options }) => {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('Silakan login terlebih dahulu untuk menggunakan fitur AI.');
  }

  const token = await currentUser.getIdToken();
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ feature, messages, ...(options ? { options } : {}) })
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `AI API error (${response.status})`);
  }
  return data;
};
