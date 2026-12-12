import { createHash } from 'node:crypto';

const hash = (value) => createHash('sha256').update(String(value), 'utf8').digest('hex');

export const FULFILLABLE_MODULES = new Set([
  'marketplace',
  'events',
  'cibarani_booking',
  'cibarani_products',
  'academy',
  'boomboom',
  'b2b_preorder',
  'data_tools',
  'plantation',
  'token_wallet',
  'bambupedia',
  'cibarani_guano',
  'bangunin',
  'build'
]);

/**
 * Prepares reads needed inside a Firestore transaction before any tx.set/tx.update.
 */
export async function getFulfillmentRefsAndSnaps(tx, db, order) {
  const sourceModule = String(order?.sourceModule || '').trim();
  const orderId = String(order?.orderId || order?.id || '').trim();
  if (!FULFILLABLE_MODULES.has(sourceModule) || !orderId) {
    return { ref: null, snap: null, sourceModule };
  }

  let ref = null;
  if (sourceModule === 'events') {
    ref = db.collection('event_transactions').doc(`evt_tx_${hash(orderId)}`);
  } else if (sourceModule === 'cibarani_booking' || sourceModule === 'cibarani_products') {
    ref = db.collection('cibarani_payment_fulfillments').doc(`cbr_${hash(orderId)}`);
  } else if (sourceModule === 'academy') {
    ref = db.collection('academy_enrollments').doc(`acad_${hash(`${order.userId}:${order.sourceRecordId || order.productId}`)}`);
  } else if (sourceModule === 'boomboom') {
    ref = db.collection('boomboom_payments').doc(`boom_pay_${hash(orderId)}`);
  } else if (sourceModule === 'b2b_preorder') {
    ref = db.collection('b2b_preorders').doc(`po_${hash(orderId)}`);
  } else {
    ref = db.collection('module_payment_fulfillments').doc(`mod_${hash(orderId)}`);
  }

  const snap = ref ? await tx.get(ref) : null;
  return { ref, snap, sourceModule };
}

/**
 * Executes idempotent fulfillment writes inside an existing Firestore transaction
 * ONLY after payment status has been verified as PAID.
 */
export function applyModuleFulfillmentInTx(tx, { order, preloaded, now }) {
  if (!order || order.fulfillmentStatus === 'fulfilled') {
    return { fulfilled: true, alreadyFulfilled: true };
  }

  const { ref, snap, sourceModule } = preloaded || {};
  if (!FULFILLABLE_MODULES.has(sourceModule)) {
    return { fulfilled: false, alreadyFulfilled: false };
  }

  if (ref && (!snap || !snap.exists)) {
    const baseRecord = {
      orderId: order.orderId,
      orderNumber: order.orderNumber || null,
      userId: order.userId,
      sourceModule,
      sourceRecordId: order.sourceRecordId || null,
      productId: order.productId || null,
      quantity: order.quantity || 1,
      amountIdr: order.totalIdr,
      currency: order.currency || 'IDR',
      status: 'paid',
      fulfilledAt: now,
      updatedAt: now
    };

    if (sourceModule === 'academy') {
      tx.set(ref, {
        ...baseRecord,
        enrollmentId: ref.id,
        courseId: order.sourceRecordId || order.productId,
        accessState: 'active'
      });
    } else if (sourceModule === 'events') {
      tx.set(ref, {
        ...baseRecord,
        transactionId: ref.id,
        eventId: order.sourceRecordId || order.productId,
        registrationStatus: 'confirmed'
      });
    } else if (sourceModule === 'boomboom') {
      tx.set(ref, {
        ...baseRecord,
        paymentId: ref.id,
        tripId: order.sourceRecordId || null
      });
    } else if (sourceModule === 'b2b_preorder') {
      tx.set(ref, {
        ...baseRecord,
        preorderId: ref.id,
        orderState: 'paid'
      });
    } else {
      tx.set(ref, {
        ...baseRecord,
        fulfillmentId: ref.id
      });
    }
  }

  return { fulfilled: true, alreadyFulfilled: Boolean(snap?.exists) };
}
