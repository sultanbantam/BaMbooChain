import React, { createContext, useContext, useState, useEffect } from 'react';
import { getIdTokenResult, onIdTokenChanged } from 'firebase/auth';
import { auth, db } from '../firebase/config';
import { useAuth } from './AuthContext';
import { subscribeMarketplaceOrdersWithClaims } from '../utils/marketplaceOrderAuth';
import { sanitizeProductImagesForStorage } from '../utils/marketplaceImageUpload';
import { 
  collection, 
  addDoc, 
  updateDoc, 
  doc, 
  deleteDoc,
  onSnapshot, 
  query, 
  where, 
  orderBy,
  serverTimestamp,
  setDoc,
  arrayUnion
} from 'firebase/firestore';
import { callServerAiChat } from '../services/aiClient';

const detectNeedsHumanAdmin = (text = '') =>
  /\b(nego|negosiasi|diskon|komplain|retur|refund|kontrak|faktur|invoice|b2b|kerjasama|wa|whatsapp)\b/i.test(String(text));

const buildDeterministicMarketplaceReply = ({ product, productName, messageText }) => {
  const name = product?.name || productName || 'Produk BaMbooChain';
  const priceText = product?.priceIdr
    ? `Rp ${Number(product.priceIdr).toLocaleString('id-ID')}`
    : 'mengikuti katalog resmi';
  const stockText = product?.stock != null ? `${product.stock} ${product?.unit || 'unit'}` : 'tersedia sesuai ketersediaan hub';
  const minOrderText = product?.minOrder ? `${product.minOrder} ${product?.unit || 'unit'}` : '1 unit';
  const lower = String(messageText || '').toLowerCase();

  if (/minimal|min\s*order|ecer|satuan/.test(lower)) {
    return `Untuk ${name}, minimal pemesanan saat ini ${minOrderText} dengan harga ${priceText} per ${product?.unit || 'unit'} (stok: ${stockText}). Anda dapat langsung klik Tambah ke Keranjang untuk lanjut memilih pengiriman.`;
  }
  if (/kirim|ongkir|kurir|paket|ekspedisi|ambil/.test(lower)) {
    return `Pengiriman ${name} mendukung Ambil Sendiri (Hub Yayasan) maupun ekspedisi pihak ketiga (JNE, J&T, SiCepat / Biteship). Ongkos kirim dihitung otomatis pada tahap Pengiriman setelah mengisi alamat & kode pos.`;
  }
  if (/bayar|pembayaran|transfer|doku|midtrans|qris|va|bmc/.test(lower)) {
    return `Pembayaran tersedia melalui DOKU Checkout / Transfer Bank (sesuai kanal aktif) serta BMC Token / bambuPAY. Silakan lanjut dari Keranjang ke Pengiriman lalu Pembayaran.`;
  }
  if (detectNeedsHumanAdmin(lower)) {
    return `Terima kasih atas pesan Anda terkait ${name} (${priceText}, stok: ${stockText}). Pertanyaan Anda telah kami teruskan ke Admin Yayasan (admin_yayasan) untuk tindak lanjut langsung.`;
  }
  return `Terima kasih telah menghubungi Admin Yayasan terkait ${name}. Harga: ${priceText}, stok: ${stockText}, minimal order: ${minOrderText}. Silakan lanjutkan pemesanan lewat keranjang atau tulis pertanyaan spesifik Anda di sini.`;
};

const MarketplaceContext = createContext();

export const useMarketplace = () => useContext(MarketplaceContext);

export const MarketplaceProvider = ({ children }) => {
  const { user } = useAuth();
  const [products, setProducts] = useState([]);
  const [shops, setShops] = useState([]);
  const [orders, setOrders] = useState([]);
  const [ordersError, setOrdersError] = useState(null);
  const [chats, setChats] = useState([]);
  const [cart, setCart] = useState(() => {
    const saved = localStorage.getItem('yayasan_cart');
    return saved ? JSON.parse(saved) : [];
  });

  // Sync Cart to LocalStorage (Cart usually remains local until checkout)
  useEffect(() => {
    localStorage.setItem('yayasan_cart', JSON.stringify(cart));
  }, [cart]);

  // Firestore Sync: Products
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, "marketplace_products"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const prods = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      setProducts(prods);
    }, (err) => console.error("Products Sync Error:", err));
    return () => unsubscribe();
  }, []);

  // Firestore Sync: Shops
  useEffect(() => {
    if (!db) return;
    const q = query(collection(db, "marketplace_shops"), orderBy("createdAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const shps = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      setShops(shps);
    }, (err) => console.error("Shops Sync Error:", err));
    return () => unsubscribe();
  }, []);

  // Firestore Sync: Orders (Authorized strictly via verified Firebase ID token claims)
  useEffect(() => {
    return subscribeMarketplaceOrdersWithClaims({
      auth,
      db,
      collection,
      query,
      where,
      orderBy,
      onSnapshot,
      getIdTokenResultFn: getIdTokenResult,
      onIdTokenChangedFn: onIdTokenChanged,
      onOrders: setOrders,
      onError: setOrdersError
    });
  }, []);

  // Firestore Sync: Chats
  useEffect(() => {
    if (!db || !user) {
      setChats([]);
      return;
    }
    
    const q = query(collection(db, "marketplace_chats"), orderBy("updatedAt", "desc"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const allChats = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));
      // Filter manually since OR queries require specific Firestore SDK versions
      const myChats = allChats.filter(c => c.buyerId === user.id || c.vendor === user.username);
      setChats(myChats);
    }, (err) => console.error("Chats Sync Error:", err));
    
    return () => unsubscribe();
  }, [user]);

  const addProduct = async (newProduct) => {
    const sanitizedImages = sanitizeProductImagesForStorage({
      img: newProduct.img,
      image: newProduct.image,
      images: newProduct.images,
    });

    const productPayload = {
      name: newProduct.name,
      description: newProduct.description || '',
      priceIdr: newProduct.priceIdr,
      category: newProduct.category,
      image: sanitizedImages.image,
      stock: newProduct.stock || 10,
      vendor: user?.username || 'Unknown Vendor'
    };

    const firestoreData = {
      ...newProduct,
      img: sanitizedImages.img,
      images: sanitizedImages.images,
      vendor: user?.username || 'Unknown Vendor',
      shopId: user?.username || 'unknown',
      createdAt: serverTimestamp(),
      isProduct: true
    };

    try {
      if (!newProduct.name || !newProduct.priceIdr || !newProduct.category) {
        console.error("Missing required product fields");
        return null;
      }

      const response = await fetch('/api/v1/market/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(productPayload)
      });

      if (response.ok) {
        const savedProduct = await response.json();
        console.log('[MarketplaceContext] Product saved via microservice API.');
        try {
          await setDoc(doc(db, "marketplace_products", savedProduct.id), {
            ...firestoreData,
            id: savedProduct.id
          });
        } catch (dbErr) {
          console.warn('[MarketplaceContext] Failed to write fallback doc to Firestore:', dbErr);
        }
        return savedProduct;
      }
      throw new Error('Microservice returned non-OK status');
    } catch (err) {
      console.warn('[MarketplaceContext] Microservice offline or error. Falling back to direct Firestore write:', err);
      try {
        const docRef = await addDoc(collection(db, "marketplace_products"), firestoreData);
        return { ...firestoreData, id: docRef.id };
      } catch (firestoreErr) {
        console.error('[MarketplaceContext] Direct Firestore fallback write failed:', firestoreErr);
        return null;
      }
    }
  };

  const createOrder = async (orderData) => {
    const orderPayload = {
      items: orderData.items,
      totalIdr: orderData.totalIdr,
      shippingAddress: orderData.shippingAddress || {},
      paymentMethod: orderData.paymentMethod || 'bmc',
      userId: user?.id || 'guest',
      userName: user?.username || 'Guest'
    };

    const firestoreData = {
      ...orderData,
      userId: user?.id || 'guest',
      userName: user?.username || 'Guest',
      status: 'pending',
      createdAt: serverTimestamp()
    };

    try {
      if (!orderData.items || !orderData.totalIdr) {
        console.error("Missing required order fields");
        return null;
      }

      const response = await fetch('/api/v1/market/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(orderPayload)
      });

      if (response.ok) {
        const savedOrder = await response.json();
        console.log('[MarketplaceContext] Order created via microservice API.');
        try {
          await setDoc(doc(db, "marketplace_orders", savedOrder.id), {
            ...firestoreData,
            id: savedOrder.id,
            status: savedOrder.status || 'pending'
          });
        } catch (dbErr) {
          console.warn('[MarketplaceContext] Failed to write fallback order to Firestore:', dbErr);
        }
        setCart([]); // Clear cart after success
        if (userId) {
          import('../services/bamboonomic/bamboonomicService').then(({ submitBamboonomicEvent }) =>
            submitBamboonomicEvent({
              activityType: 'ACT09',
              sourceModule: 'Marketplace',
              sourceRecordId: savedOrder.id,
              eventPayload: { totalAmount: firestoreData.totalAmount }
            })
          ).catch(() => {});
        }
        return savedOrder;
      }
      throw new Error('Microservice returned non-OK status');
    } catch (err) {
      console.warn('[MarketplaceContext] Microservice offline or error. Falling back to direct Firestore write:', err);
      try {
        const docRef = await addDoc(collection(db, "marketplace_orders"), firestoreData);
        setCart([]); // Clear cart after success
        if (userId) {
          import('../services/bamboonomic/bamboonomicService').then(({ submitBamboonomicEvent }) =>
            submitBamboonomicEvent({
              activityType: 'ACT09',
              sourceModule: 'Marketplace',
              sourceRecordId: docRef.id,
              eventPayload: { totalAmount: firestoreData.totalAmount }
            })
          ).catch(() => {});
        }
        return { id: docRef.id, ...firestoreData };
      } catch (firestoreErr) {
        console.error('[MarketplaceContext] Direct Firestore fallback order write failed:', firestoreErr);
        return null;
      }
    }
  };

  const updateOrderStatus = async (orderId, status) => {
    try {
      const response = await fetch(`/api/v1/market/orders/${orderId}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });

      if (response.ok) {
        console.log('[MarketplaceContext] Order status updated via microservice API.');
        try {
          await updateDoc(doc(db, "marketplace_orders", orderId), { status });
        } catch (dbErr) {
          console.warn('[MarketplaceContext] Failed to update order status in Firestore fallback:', dbErr);
        }
        return true;
      }
      throw new Error('Microservice returned non-OK status');
    } catch (err) {
      console.warn('[MarketplaceContext] Microservice offline or error. Falling back to direct Firestore update:', err);
      try {
        await updateDoc(doc(db, "marketplace_orders", orderId), { status });
        return true;
      } catch (firestoreErr) {
        console.error('[MarketplaceContext] Direct Firestore fallback status update failed:', firestoreErr);
        return false;
      }
    }
  };

  const deleteProduct = async (productId) => {
    try {
      const response = await fetch(`/api/v1/market/products/${productId}`, {
        method: 'DELETE'
      });

      if (response.ok) {
        console.log('[MarketplaceContext] Product deleted via microservice API.');
        try {
          await deleteDoc(doc(db, "marketplace_products", productId));
        } catch (dbErr) {
          console.warn('[MarketplaceContext] Failed to delete product in Firestore fallback:', dbErr);
        }
        return true;
      }
      throw new Error('Microservice returned non-OK status');
    } catch (err) {
      console.warn('[MarketplaceContext] Microservice offline or error. Falling back to direct Firestore delete:', err);
      try {
        await deleteDoc(doc(db, "marketplace_products", productId));
        return true;
      } catch (firestoreErr) {
        console.error('[MarketplaceContext] Direct Firestore fallback delete failed:', firestoreErr);
        return false;
      }
    }
  };

  const updateProduct = async (productId, data) => {
    let nextData = data;
    if (data && ('img' in data || 'image' in data || 'images' in data)) {
      const sanitized = sanitizeProductImagesForStorage({
        img: data.img,
        image: data.image,
        images: data.images,
      });
      nextData = {
        ...data,
        ...(data.img !== undefined ? { img: sanitized.img } : {}),
        ...(data.image !== undefined ? { image: sanitized.image } : {}),
        ...(data.images !== undefined ? { images: sanitized.images } : {}),
      };
    }
    try {
      const response = await fetch(`/api/v1/market/products/${productId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextData)
      });

      if (response.ok) {
        console.log('[MarketplaceContext] Product updated via microservice API.');
        try {
          await updateDoc(doc(db, "marketplace_products", productId), nextData);
        } catch (dbErr) {
          console.warn('[MarketplaceContext] Failed to update product in Firestore fallback:', dbErr);
        }
        return true;
      }
      throw new Error('Microservice returned non-OK status');
    } catch (err) {
      console.warn('[MarketplaceContext] Microservice offline or error. Falling back to direct Firestore update:', err);
      try {
        await updateDoc(doc(db, "marketplace_products", productId), nextData);
        return true;
      } catch (firestoreErr) {
        console.error('[MarketplaceContext] Direct Firestore fallback update failed:', firestoreErr);
        return false;
      }
    }
  };

  const createShop = async (shopData) => {
    const firestoreData = {
      ...shopData,
      ownerId: user?.id,
      shopId: user?.username, // Use username as unique shop ID identifier
      createdAt: serverTimestamp()
    };
    try {
      // Use setDoc with username to ensure 1 shop per user
      await setDoc(doc(db, "marketplace_shops", user?.username), firestoreData);
      return true;
    } catch (err) {
      console.error('[MarketplaceContext] Failed to create shop:', err);
      return false;
    }
  };

  const updateShop = async (shopId, shopData) => {
    try {
      await updateDoc(doc(db, "marketplace_shops", shopId), shopData);
      return true;
    } catch (err) {
      console.error('[MarketplaceContext] Failed to update shop:', err);
      return false;
    }
  };

  const addToCart = (product) => {
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      if (existing) return prev.map(item => item.id === product.id ? { ...item, qty: item.qty + 1 } : item);
      return [...prev, { ...product, qty: 1 }];
    });
  };

  const removeFromCart = (productId) => {
    setCart(prev => prev.filter(item => item.id !== productId));
  };

  const updateCartQty = (productId, delta) => {
    setCart(prev => prev.map(item => 
      item.id === productId ? { ...item, qty: Math.max(1, item.qty + delta) } : item
    ));
  };

  const markChatRead = async (chatId, role = 'user') => {
    if (!db || !chatId) return;
    try {
      const chatRef = doc(db, "marketplace_chats", chatId);
      const patch = role === 'vendor'
        ? { unreadByAdmin: 0 }
        : { unreadByBuyer: 0 };
      await updateDoc(chatRef, patch);
    } catch {
      // Ignore if chat is new or not yet persisted
    }
  };

  const triggerAdminAutoReply = async ({ chatRef, product, productName, messageText, needsHuman }) => {
    let replyText = '';
    try {
      const productContext = [
        `Produk: ${product?.name || productName || 'Produk BaMbooChain'}`,
        `Harga: ${product?.priceIdr ? `Rp ${Number(product.priceIdr).toLocaleString('id-ID')}` : 'Lihat katalog'}`,
        `Stok: ${product?.stock != null ? product.stock : 'Tersedia sesuai katalog'}`,
        `Minimal Order: ${product?.minOrder || 1} ${product?.unit || 'unit'}`,
        product?.description ? `Deskripsi: ${String(product.description).slice(0, 400)}` : ''
      ].filter(Boolean).join('\n');

      const aiRes = await callServerAiChat({
        feature: 'marketplace_cs',
        messages: [
          {
            role: 'user',
            content: `Data Produk:\n${productContext}\n\nPertanyaan Pembeli:\n${messageText}`
          }
        ]
      });
      replyText = String(aiRes?.reply || aiRes?.text || aiRes?.content || '').trim();
    } catch {
      // Fall back cleanly to deterministic product-grounded response
    }

    if (!replyText) {
      replyText = buildDeterministicMarketplaceReply({ product, productName, messageText });
    }

    const autoMessage = {
      id: Date.now() + 1,
      text: replyText,
      sender: 'vendor',
      isAutoReply: true,
      senderName: 'Admin Yayasan (Auto)',
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timestamp: Date.now() + 1
    };

    try {
      await updateDoc(chatRef, {
        messages: arrayUnion(autoMessage),
        lastSender: 'vendor',
        lastMessageText: replyText.slice(0, 140),
        unreadByBuyer: 1,
        needsHumanAdmin: needsHuman,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.warn('Auto-reply update failed:', err);
    }
  };

  const sendMessage = async (chatId, productId, productName, vendor, messageText, isVendor) => {
    try {
      const chatRef = doc(db, "marketplace_chats", chatId);
      const needsHuman = !isVendor && detectNeedsHumanAdmin(messageText);
      const newMessage = {
        id: Date.now(),
        text: messageText,
        sender: isVendor ? 'vendor' : 'user',
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        timestamp: Date.now()
      };

      const existingChat = chats.find(c => c.id === chatId);
      const matchedProduct = products.find(p => p.id === productId);
      const targetVendor = vendor || existingChat?.vendor || 'admin_yayasan';

      if (existingChat) {
        await updateDoc(chatRef, {
          messages: [...existingChat.messages, newMessage],
          lastSender: isVendor ? 'vendor' : 'user',
          lastMessageText: String(messageText).slice(0, 140),
          unreadByAdmin: isVendor ? 0 : (Number(existingChat.unreadByAdmin || 0) + 1),
          unreadByBuyer: isVendor ? (Number(existingChat.unreadByBuyer || 0) + 1) : 0,
          needsHumanAdmin: isVendor ? false : (Boolean(existingChat.needsHumanAdmin) || needsHuman),
          updatedAt: serverTimestamp()
        });
      } else {
        const greetingMessage = {
          id: Date.now() - 1,
          text: `Halo! Ada yang bisa kami bantu terkait produk ${productName}?`,
          sender: 'vendor',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          timestamp: Date.now() - 1000
        };
        const initialMessages = productId === 'admin_checkout' ? [newMessage] : [greetingMessage, newMessage];
        
        const docData = {
          productId: productId || 'unknown',
          productName: productName || 'Produk',
          vendor: targetVendor,
          buyerId: user.id,
          buyerName: user.username,
          messages: initialMessages,
          lastSender: isVendor ? 'vendor' : 'user',
          lastMessageText: String(messageText).slice(0, 140),
          unreadByAdmin: isVendor ? 0 : 1,
          unreadByBuyer: isVendor ? 1 : 0,
          needsHumanAdmin: needsHuman,
          updatedAt: serverTimestamp(),
          createdAt: serverTimestamp()
        };
        await setDoc(chatRef, docData);
      }

      if (!isVendor && (targetVendor === 'admin_yayasan' || /yayasan/i.test(targetVendor))) {
        triggerAdminAutoReply({
          chatRef,
          product: matchedProduct,
          productName,
          messageText,
          needsHuman
        });
      }
      return true;
    } catch (err) {
      console.error("Send Message Error:", err);
      return false;
    }
  };

  return (
    <MarketplaceContext.Provider value={{
      products, shops, orders, ordersError, cart, chats,
      addProduct, updateProduct, deleteProduct, createOrder, updateOrderStatus,
      addToCart, removeFromCart, updateCartQty, setCart, sendMessage, markChatRead,
      createShop, updateShop
    }}>
      {children}
    </MarketplaceContext.Provider>
  );
};
