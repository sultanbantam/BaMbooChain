export function hasServerAdminClaim(claims) {
  return Boolean(claims && (claims.admin === true || claims.role === 'admin_yayasan'));
}

export function getOrderCreatedAtMs(createdAt) {
  if (!createdAt) return 0;
  if (typeof createdAt.toMillis === 'function') return createdAt.toMillis();
  if (typeof createdAt.seconds === 'number') return createdAt.seconds * 1000;
  if (typeof createdAt._seconds === 'number') return createdAt._seconds * 1000;
  const parsed = Date.parse(createdAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function sortOrdersByCreatedAtDesc(orders = []) {
  return [...orders].sort((a, b) => getOrderCreatedAtMs(b?.createdAt) - getOrderCreatedAtMs(a?.createdAt));
}

/**
 * Subscribes to marketplace_orders using verified Firebase ID token claims only.
 * Never runs the unfiltered admin query until getIdTokenResult resolves with
 * admin === true or role === 'admin_yayasan'.
 */
export function subscribeMarketplaceOrdersWithClaims({
  auth,
  db,
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  getIdTokenResultFn,
  onIdTokenChangedFn,
  onOrders,
  onError
}) {
  if (!db || !auth) {
    onOrders([]);
    onError?.(null);
    return () => {};
  }

  let activeSnapshotUnsub = null;
  let disposed = false;
  let seq = 0;

  const cleanupSnapshot = () => {
    if (typeof activeSnapshotUnsub === 'function') {
      activeSnapshotUnsub();
      activeSnapshotUnsub = null;
    }
  };

  const authUnsub = onIdTokenChangedFn(auth, async (fbUser) => {
    const currentSeq = ++seq;
    cleanupSnapshot();

    if (!fbUser || !fbUser.uid) {
      onOrders([]);
      onError?.(null);
      return;
    }

    let isServerAdmin = false;
    try {
      const tokenResult = await getIdTokenResultFn(fbUser);
      if (disposed || currentSeq !== seq) return;
      isServerAdmin = hasServerAdminClaim(tokenResult?.claims);
    } catch (err) {
      if (disposed || currentSeq !== seq) return;
      console.error('Token Claims Sync Error:', err?.code || 'unknown', err?.message || err);
      isServerAdmin = false;
    }

    const ordersRef = collection(db, 'marketplace_orders');
    const q = isServerAdmin
      ? query(ordersRef, orderBy('createdAt', 'desc'))
      : query(ordersRef, where('userId', '==', fbUser.uid));

    activeSnapshotUnsub = onSnapshot(
      q,
      (snapshot) => {
        if (disposed || currentSeq !== seq) return;
        const ords = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }));
        onOrders(isServerAdmin ? ords : sortOrdersByCreatedAtDesc(ords));
        onError?.(null);
      },
      (err) => {
        if (disposed || currentSeq !== seq) return;
        console.error('Orders Sync Error:', err?.code || 'unknown', err?.message || err);
        onError?.(err?.message || 'Gagal memuat riwayat pesanan.');
      }
    );
  });

  return () => {
    disposed = true;
    seq += 1;
    cleanupSnapshot();
    if (typeof authUnsub === 'function') authUnsub();
  };
}
