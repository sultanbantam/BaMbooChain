import { auth, db } from '../../firebase/config';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import {
  INITIAL_ACTIVITY_TYPES,
  INITIAL_PROGRAM_CONFIG,
  buildIdempotencyKey
} from './bamboonomicCore';

const getIdTokenSafe = async () => {
  try {
    if (auth?.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    // ignore
  }
  return null;
};

const apiFetch = async (action, options = {}) => {
  const token = await getIdTokenSafe();
  if (!token) throw new Error('AUTH_REQUIRED');

  const res = await fetch(`/api/bamboonomic/${action}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {})
    }
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `API error (${res.status})`);
  }
  return data;
};

/**
 * Emit a Bamboonomic contribution event from any of the 17 ecosystem modules.
 * Server-side auth verifies the Firebase ID Token and enforces idempotency & anti-fraud.
 */
export const submitBamboonomicEvent = async ({
  activityType,
  sourceModule,
  sourceRecordId,
  eventPayload = {},
  evidenceRef = ''
}) => {
  try {
    return await apiFetch('events', {
      method: 'POST',
      body: JSON.stringify({
        activityType,
        sourceModule,
        sourceRecordId,
        eventPayload,
        evidenceRef
      })
    });
  } catch (err) {
    console.warn('[Bamboonomic] Event submission skipped or deferred:', err.message);
    return { success: false, error: err.message };
  }
};

export const requestBamboonomicClaim = async ({ amountMicroBmc = null, userId }) => {
  const idempotencyKey = `claim:${userId}:${Date.now()}`;
  return apiFetch('claim', {
    method: 'POST',
    body: JSON.stringify({ amountMicroBmc, idempotencyKey })
  });
};

export const fetchUserBamboonomicDashboard = async (userId) => {
  if (!userId) {
    return {
      summary: {
        approved_micro_bmc: 0,
        reversed_micro_bmc: 0,
        reserved_micro_bmc: 0,
        converted_micro_bmc: 0,
        claimable_micro_bmc: 0,
        pending_claim_micro_bmc: 0,
        paid_micro_bmc: 0,
        pending_review_events_count: 0,
        total_events_count: 0
      },
      activityTypes: INITIAL_ACTIVITY_TYPES,
      events: [],
      ledger: [],
      claims: [],
      payouts: []
    };
  }

  try {
    const [summaryRes, actRes, ledgerRes, claimsRes] = await Promise.all([
      apiFetch('summary'),
      apiFetch('activities'),
      apiFetch('ledger'),
      apiFetch('claims')
    ]);
    return {
      summary: summaryRes.summary,
      activityTypes: actRes.activityTypes?.length ? actRes.activityTypes : INITIAL_ACTIVITY_TYPES,
      events: actRes.events || [],
      ledger: ledgerRes.ledger || [],
      claims: claimsRes.claims || [],
      payouts: claimsRes.payouts || []
    };
  } catch {
    // Read-only Firestore fallback (never fabricates balances or transactions)
    try {
      const [eventsSnap, ledgerSnap, claimsSnap, payoutsSnap, typesSnap] = await Promise.all([
        getDocs(query(collection(db, 'reward_events'), where('user_id', '==', userId), limit(100))),
        getDocs(query(collection(db, 'reward_ledger'), where('user_id', '==', userId), limit(100))),
        getDocs(query(collection(db, 'reward_claims'), where('user_id', '==', userId), limit(50))),
        getDocs(query(collection(db, 'reward_payouts'), where('user_id', '==', userId), limit(50))),
        getDocs(query(collection(db, 'reward_activity_types'), limit(25)))
      ]);

      const events = eventsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const ledger = ledgerSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const claims = claimsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const payouts = payoutsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const activityTypes = typesSnap.empty
        ? INITIAL_ACTIVITY_TYPES
        : typesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

      let approved = 0;
      let reversed = 0;
      let debited = 0;
      for (const l of ledger) {
        if (l.entry_type === 'CREDIT' && l.status === 'APPROVED') approved += Number(l.amount_micro_bmc || 0);
        else if (l.entry_type === 'REVERSAL') reversed += Number(l.amount_micro_bmc || 0);
        else if (l.entry_type === 'CLAIM_DEBIT') debited += Number(l.amount_micro_bmc || 0);
      }
      const netApproved = Math.max(0, approved - reversed);
      const claimable = Math.max(0, netApproved - debited);
      const paid = claims.filter((c) => c.status === 'PAID').reduce((s, c) => s + Number(c.amount_micro_bmc || 0), 0);
      const pendingClaim = claims
        .filter((c) => ['PENDING', 'APPROVED', 'PROCESSING'].includes(c.status))
        .reduce((s, c) => s + Number(c.amount_micro_bmc || 0), 0);

      return {
        summary: {
          approved_micro_bmc: netApproved,
          reversed_micro_bmc: reversed,
          reserved_micro_bmc: pendingClaim,
          converted_micro_bmc: 0,
          claimable_micro_bmc: claimable,
          pending_claim_micro_bmc: pendingClaim,
          paid_micro_bmc: paid,
          pending_review_events_count: events.filter((e) => e.status === 'PENDING_REVIEW').length,
          total_events_count: events.length
        },
        activityTypes,
        events,
        ledger,
        claims,
        payouts
      };
    } catch {
      return {
        summary: {
          approved_micro_bmc: 0,
          reversed_micro_bmc: 0,
          reserved_micro_bmc: 0,
          converted_micro_bmc: 0,
          claimable_micro_bmc: 0,
          pending_claim_micro_bmc: 0,
          paid_micro_bmc: 0,
          pending_review_events_count: 0,
          total_events_count: 0
        },
        activityTypes: INITIAL_ACTIVITY_TYPES,
        events: [],
        ledger: [],
        claims: [],
        payouts: []
      };
    }
  }
};

export const fetchAdminBamboonomicData = async () => {
  const res = await apiFetch('admin-overview');
  return {
    program: res.program || INITIAL_PROGRAM_CONFIG,
    activityTypes: res.activityTypes?.length ? res.activityTypes : INITIAL_ACTIVITY_TYPES,
    allocations: res.allocations || [],
    events: res.events || [],
    ledger: res.ledger || [],
    claims: res.claims || [],
    payouts: res.payouts || [],
    auditLogs: res.auditLogs || []
  };
};

export const adminVerifyEvent = (payload) =>
  apiFetch('admin-verify', { method: 'POST', body: JSON.stringify(payload) });

export const adminApprovePayout = (payload) =>
  apiFetch('admin-approve', { method: 'POST', body: JSON.stringify(payload) });

export const adminUpdateAllocation = (payload) =>
  apiFetch('admin-allocations', { method: 'POST', body: JSON.stringify(payload) });

export const adminReverseLedger = (payload) =>
  apiFetch('admin-reverse', { method: 'POST', body: JSON.stringify(payload) });

export const serverSpendBmc = ({ amountBmc, description, category = 'Spend', idempotencyKey }) =>
  apiFetch('balance-spend', {
    method: 'POST',
    body: JSON.stringify({ amountBmc, description, category, idempotencyKey })
  });

export const serverStakeBmc = ({ amountBmc, role = 'Validator', kodibaTier = null, idempotencyKey }) =>
  apiFetch('balance-stake', {
    method: 'POST',
    body: JSON.stringify({ amountBmc, role, kodibaTier, idempotencyKey })
  });

export const serverGiftBmc = ({ targetUserId, amountBmc, description, idempotencyKey }) =>
  apiFetch('balance-gift', {
    method: 'POST',
    body: JSON.stringify({ targetUserId, amountBmc, description, idempotencyKey })
  });

export const serverCompleteDailyMission = ({ missionId, rewardBmc, idempotencyKey }) =>
  apiFetch('balance-mission', {
    method: 'POST',
    body: JSON.stringify({ missionId, rewardBmc, idempotencyKey })
  });

export const serverKnowledgeReward = ({ itemId }) =>
  apiFetch('balance-knowledge-reward', {
    method: 'POST',
    body: JSON.stringify({ itemId })
  });

export const serverEventReward = ({ actionType, eventId, eventTitle }) =>
  apiFetch('balance-event-reward', {
    method: 'POST',
    body: JSON.stringify({ actionType, eventId, eventTitle })
  });

export const serverClaimLoginReferrals = () =>
  apiFetch('balance-referral-claim', {
    method: 'POST',
    body: JSON.stringify({})
  });

export const serverApproveValidation = ({ validationId, submitterReward, plantingId, submitterId }) =>
  apiFetch('balance-validation-approve', {
    method: 'POST',
    body: JSON.stringify({ validationId, submitterReward, plantingId, submitterId })
  });

export const serverDailyCheckin = () =>
  apiFetch('balance-checkin', {
    method: 'POST',
    body: JSON.stringify({})
  });

export { buildIdempotencyKey };
