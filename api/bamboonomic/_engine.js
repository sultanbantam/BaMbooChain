import { verifyMessage } from 'ethers';
import {
  BMC_CONTRACT_CONFIG,
  INITIAL_ACTIVITY_TYPES,
  INITIAL_PROGRAM_CONFIG,
  WALLET_STATUS,
  buildIdempotencyKey,
  buildWalletChallengeMessage,
  computeRewardScoreAndMicroBmc,
  hasBamboonomicRole,
  resolveWalletStatus,
  toMicroBmc,
  validateAntiFraud
} from '../../src/services/bamboonomic/bamboonomicCore.js';

/**
 * In-memory transactional store for automated tests & local verification
 */
export class InMemoryBamboonomicStore {
  constructor(seedUsers = {}) {
    this.collections = {
      users: { ...seedUsers },
      reward_programs: {},
      reward_activity_types: {},
      reward_allocations: {},
      reward_events: {},
      reward_scores: {},
      reward_ledger: {},
      reward_claims: {},
      reward_payouts: {},
      reward_admin_logs: {}
    };
    this._seq = 1;
  }

  nextId(prefix) {
    this._seq += 1;
    return `${prefix}_${Date.now()}_${this._seq}`;
  }

  async getDoc(col, id) {
    return this.collections[col]?.[id] ? { ...this.collections[col][id] } : null;
  }

  async setDoc(col, id, data) {
    if (!this.collections[col]) this.collections[col] = {};
    this.collections[col][id] = { id, ...data };
    return this.collections[col][id];
  }

  async listDocs(col, predicate = null) {
    const all = Object.values(this.collections[col] || {}).map((d) => ({ ...d }));
    return predicate ? all.filter(predicate) : all;
  }

  async runTransaction(fn) {
    return fn(this);
  }
}

/**
 * Firestore Admin adapter using the same interface as InMemoryBamboonomicStore
 */
export class FirestoreBamboonomicStore {
  constructor(db) {
    this.db = db;
  }

  nextId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  async getDoc(col, id) {
    const snap = await this.db.collection(col).doc(id).get();
    return snap.exists ? { id: snap.id, ...snap.data() } : null;
  }

  async setDoc(col, id, data) {
    await this.db.collection(col).doc(id).set(data, { merge: true });
    return { id, ...data };
  }

  async listDocs(col, predicate = null) {
    const snap = await this.db.collection(col).limit(500).get();
    const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    return predicate ? all.filter(predicate) : all;
  }

  async runTransaction(fn) {
    return this.db.runTransaction(async (tx) => {
      const txProxy = {
        nextId: (p) => this.nextId(p),
        getDoc: async (col, id) => {
          const snap = await tx.get(this.db.collection(col).doc(id));
          return snap.exists ? { id: snap.id, ...snap.data() } : null;
        },
        setDoc: async (col, id, data) => {
          tx.set(this.db.collection(col).doc(id), data, { merge: true });
          return { id, ...data };
        },
        listDocs: async (col, predicate = null) => {
          const snap = await tx.get(this.db.collection(col).limit(500));
          const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          return predicate ? all.filter(predicate) : all;
        }
      };
      return fn(txProxy);
    });
  }
}

/**
 * Default test-mode blockchain distribution adapter (never executes real transfers in dev/test)
 */
export const createMockBlockchainClient = ({ shouldFail = false } = {}) => ({
  isMock: true,
  async submitTransfer({ walletAddress, amountMicroBmc, claimId }) {
    if (shouldFail) {
      return {
        submitted: false,
        confirmed: false,
        transactionHash: null,
        confirmationCount: 0,
        error: 'Simulated RPC transfer failure'
      };
    }
    const txHash = `0xmock_${claimId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 16)}_${amountMicroBmc}`;
    return {
      submitted: true,
      confirmed: true,
      transactionHash: txHash,
      confirmationCount: 3,
      network: BMC_CONTRACT_CONFIG.network,
      contractAddress: BMC_CONTRACT_CONFIG.address,
      walletAddress
    };
  }
});

export const createBamboonomicEngine = (store) => {
  const ensureInitialized = async () => {
    const prog = await store.getDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id);
    if (!prog) {
      await store.setDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id, {
        ...INITIAL_PROGRAM_CONFIG,
        created_at: new Date().toISOString()
      });
    }

    const existingTypes = await store.listDocs('reward_activity_types');
    if (existingTypes.length === 0) {
      for (const act of INITIAL_ACTIVITY_TYPES) {
        await store.setDoc('reward_activity_types', act.id, act);
        const allocatedMicro = Math.floor((INITIAL_PROGRAM_CONFIG.total_budget_micro_bmc * act.weight_bps) / 10000);
        await store.setDoc('reward_allocations', `${INITIAL_PROGRAM_CONFIG.id}_${act.id}`, {
          id: `${INITIAL_PROGRAM_CONFIG.id}_${act.id}`,
          program_id: INITIAL_PROGRAM_CONFIG.id,
          activity_type: act.id,
          weight_bps: act.weight_bps,
          allocated_micro_bmc: allocatedMicro,
          spent_micro_bmc: 0,
          updated_at: new Date().toISOString()
        });
      }
    }
  };

  const getUserBalanceSummary = async (userId) => {
    await ensureInitialized();
    const [ledger, claims, events] = await Promise.all([
      store.listDocs('reward_ledger', (l) => l.user_id === userId),
      store.listDocs('reward_claims', (c) => c.user_id === userId),
      store.listDocs('reward_events', (e) => e.user_id === userId)
    ]);

    let approvedMicro = 0;
    let reversedMicro = 0;
    let claimedDebitMicro = 0;
    for (const entry of ledger) {
      if (entry.entry_type === 'CREDIT' && entry.status === 'APPROVED') {
        approvedMicro += Math.trunc(Number(entry.amount_micro_bmc) || 0);
      } else if (entry.entry_type === 'REVERSAL') {
        reversedMicro += Math.trunc(Number(entry.amount_micro_bmc) || 0);
      } else if (entry.entry_type === 'CLAIM_DEBIT') {
        claimedDebitMicro += Math.trunc(Number(entry.amount_micro_bmc) || 0);
      }
    }

    const pendingEvents = events.filter((e) => e.status === 'PENDING_REVIEW');
    const paidMicro = claims
      .filter((c) => c.status === 'PAID')
      .reduce((sum, c) => sum + Math.trunc(Number(c.amount_micro_bmc) || 0), 0);
    const pendingClaimMicro = claims
      .filter((c) => c.status === 'PENDING' || c.status === 'APPROVED' || c.status === 'PROCESSING')
      .reduce((sum, c) => sum + Math.trunc(Number(c.amount_micro_bmc) || 0), 0);

    const netApprovedMicro = Math.max(0, approvedMicro - reversedMicro);
    const claimableMicro = Math.max(0, netApprovedMicro - claimedDebitMicro);

    return {
      user_id: userId,
      approved_micro_bmc: netApprovedMicro,
      reversed_micro_bmc: reversedMicro,
      reserved_micro_bmc: pendingClaimMicro,
      converted_micro_bmc: 0,
      claimable_micro_bmc: claimableMicro,
      pending_claim_micro_bmc: pendingClaimMicro,
      paid_micro_bmc: paidMicro,
      pending_review_events_count: pendingEvents.length,
      total_events_count: events.length
    };
  };

  const submitEvent = async ({
    userId,
    activityType,
    sourceModule,
    sourceRecordId,
    eventPayload = {},
    evidenceRef = '',
    qualityScore = 1.0,
    impactMultiplier = 1.0
  }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized user'), { statusCode: 401 });

    const activityConfig = await store.getDoc('reward_activity_types', activityType);
    if (!activityConfig || !activityConfig.active) {
      throw Object.assign(new Error(`Invalid or inactive activity type: ${activityType}`), { statusCode: 400 });
    }

    const idempotencyKey = buildIdempotencyKey({ activityType, sourceModule, sourceRecordId, userId });

    return store.runTransaction(async (tx) => {
      const allocId = `${INITIAL_PROGRAM_CONFIG.id}_${activityType}`;
      const [allEvents, allocation, program, userLedger] = await Promise.all([
        tx.listDocs('reward_events'),
        !activityConfig.requires_manual_review ? tx.getDoc('reward_allocations', allocId) : Promise.resolve(null),
        !activityConfig.requires_manual_review ? tx.getDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id) : Promise.resolve(null),
        !activityConfig.requires_manual_review
          ? tx.listDocs('reward_ledger', (l) => l.user_id === userId && l.entry_type === 'CREDIT' && l.status === 'APPROVED')
          : Promise.resolve([])
      ]);

      const existingByKey = allEvents.find((e) => e.idempotency_key === idempotencyKey);
      if (existingByKey) {
        return { duplicate: true, event: existingByKey };
      }

      const existingUserEvents = allEvents.filter((e) => e.user_id === userId);
      const fraudCheck = validateAntiFraud({
        event: {
          user_id: userId,
          activity_type: activityType,
          source_module: sourceModule,
          source_record_id: sourceRecordId,
          idempotency_key: idempotencyKey,
          event_payload: eventPayload,
          evidence_ref: evidenceRef
        },
        activityConfig,
        existingUserEvents,
        allEvents
      });

      if (!fraudCheck.ok) {
        throw Object.assign(new Error(fraudCheck.message), { statusCode: 409, code: fraudCheck.code });
      }

      const eventId = tx.nextId('evt');
      const nowIso = new Date().toISOString();

      if (!activityConfig.requires_manual_review) {
        const remainingCategoryBudget = Math.max(
          0,
          (allocation?.allocated_micro_bmc || 0) - (allocation?.spent_micro_bmc || 0)
        );
        const remainingProgramBudget = Math.max(
          0,
          (program?.total_budget_micro_bmc || 0) - (program?.spent_budget_micro_bmc || 0)
        );
        const remainingBudgetMicroBmc = Math.min(remainingCategoryBudget, remainingProgramBudget);

        const nowMs = Date.now();
        const userActLedger = userLedger.filter((l) => l.activity_type === activityType);
        const sumSince = (sinceMs) =>
          userActLedger
            .filter((l) => new Date(l.created_at).getTime() >= sinceMs)
            .reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0);

        const calc = computeRewardScoreAndMicroBmc({
          activityConfig,
          qualityScore: 1.0,
          verificationScore: 1.0,
          impactMultiplier: 1.0,
          remainingBudgetMicroBmc,
          userDailyMicroBmc: sumSince(nowMs - 86400000),
          userWeeklyMicroBmc: sumSince(nowMs - 7 * 86400000),
          userMonthlyMicroBmc: sumSince(nowMs - 30 * 86400000),
          userTotalMicroBmc: userActLedger.reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0)
        });

        if (calc.amountMicroBmc <= 0) {
          throw Object.assign(
            new Error(`Reward cap or budget reached: ${calc.cappedReason || 'CAP_REACHED'}`),
            { statusCode: 409, code: calc.cappedReason || 'CAP_REACHED' }
          );
        }

        const verifiedEvent = {
          id: eventId,
          user_id: userId,
          activity_type: activityType,
          source_module: sourceModule,
          source_record_id: String(sourceRecordId),
          idempotency_key: idempotencyKey,
          event_payload: eventPayload,
          evidence_ref: evidenceRef || '',
          quality_score: 1.0,
          impact_multiplier: 1.0,
          reviewer_id: 'SYSTEM_AUTO',
          status: 'VERIFIED',
          created_at: nowIso,
          verified_at: nowIso
        };
        await tx.setDoc('reward_events', eventId, verifiedEvent);

        const scoreId = tx.nextId('scr');
        await tx.setDoc('reward_scores', scoreId, {
          id: scoreId,
          event_id: eventId,
          user_id: userId,
          base_weight: activityConfig.weight_bps / 10000,
          quality_score: 1.0,
          verification_score: 1.0,
          impact_multiplier: 1.0,
          final_score: calc.rewardScore,
          calculated_micro_bmc: calc.amountMicroBmc,
          created_at: nowIso
        });

        const ledgerId = tx.nextId('ldg');
        const ledgerEntry = {
          id: ledgerId,
          user_id: userId,
          activity_type: activityType,
          event_id: eventId,
          entry_type: 'CREDIT',
          amount_micro_bmc: calc.amountMicroBmc,
          status: 'APPROVED',
          reference_id: idempotencyKey,
          created_at: nowIso
        };
        await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

        if (allocation) {
          await tx.setDoc('reward_allocations', allocId, {
            ...allocation,
            spent_micro_bmc: (allocation.spent_micro_bmc || 0) + calc.amountMicroBmc,
            updated_at: nowIso
          });
        }
        if (program) {
          await tx.setDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id, {
            ...program,
            spent_budget_micro_bmc: (program.spent_budget_micro_bmc || 0) + calc.amountMicroBmc
          });
        }

        return { duplicate: false, event: verifiedEvent, ledgerEntry };
      }

      const eventRecord = {
        id: eventId,
        user_id: userId,
        activity_type: activityType,
        source_module: sourceModule,
        source_record_id: String(sourceRecordId),
        idempotency_key: idempotencyKey,
        event_payload: eventPayload,
        evidence_ref: evidenceRef || '',
        quality_score: qualityScore,
        impact_multiplier: impactMultiplier,
        status: 'PENDING_REVIEW',
        created_at: nowIso,
        verified_at: null
      };

      await tx.setDoc('reward_events', eventId, eventRecord);
      return { duplicate: false, event: eventRecord };
    });
  };

  const verifyEvent = async ({
    actor,
    eventId,
    approved = true,
    qualityScore = null,
    verificationScore = 1.0,
    impactMultiplier = null,
    reason = ''
  }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'REVIEWER')) {
      throw Object.assign(new Error('Forbidden: Reviewer or Admin role required'), { statusCode: 403 });
    }

    return store.runTransaction(async (tx) => {
      const event = await tx.getDoc('reward_events', eventId);
      if (!event) throw Object.assign(new Error('Event not found'), { statusCode: 404 });
      if (event.status !== 'PENDING_REVIEW') {
        throw Object.assign(new Error('Event already processed'), { statusCode: 409 });
      }

      const nowIso = new Date().toISOString();
      if (!approved) {
        const rejected = {
          ...event,
          status: 'REJECTED',
          reviewer_id: actor.id || actor.uid,
          rejection_reason: reason || 'Verification rejected',
          verified_at: nowIso
        };
        await tx.setDoc('reward_events', eventId, rejected);
        await tx.setDoc('reward_admin_logs', tx.nextId('log'), {
          admin_id: actor.id || actor.uid,
          admin_role: actor.bamboonomicRole || actor.role || 'REVIEWER',
          action: 'EVENT_REJECTED',
          target_id: eventId,
          previous_value: 'PENDING_REVIEW',
          new_value: 'REJECTED',
          reason: reason || 'Rejected by reviewer',
          created_at: nowIso
        });
        return { event: rejected, ledgerEntry: null };
      }

      const activityConfig = await tx.getDoc('reward_activity_types', event.activity_type);
      const allocId = `${INITIAL_PROGRAM_CONFIG.id}_${event.activity_type}`;
      const allocation = await tx.getDoc('reward_allocations', allocId);
      const program = await tx.getDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id);

      const remainingCategoryBudget = Math.max(
        0,
        (allocation?.allocated_micro_bmc || 0) - (allocation?.spent_micro_bmc || 0)
      );
      const remainingProgramBudget = Math.max(
        0,
        (program?.total_budget_micro_bmc || 0) - (program?.spent_budget_micro_bmc || 0)
      );
      const remainingBudgetMicroBmc = Math.min(remainingCategoryBudget, remainingProgramBudget);

      const userLedger = await tx.listDocs(
        'reward_ledger',
        (l) => l.user_id === event.user_id && l.entry_type === 'CREDIT' && l.status === 'APPROVED'
      );
      const nowMs = Date.now();
      const dayAgo = nowMs - 86400000;
      const weekAgo = nowMs - 7 * 86400000;
      const monthAgo = nowMs - 30 * 86400000;

      const userActLedger = userLedger.filter((l) => l.activity_type === event.activity_type);
      const sumSince = (sinceMs) =>
        userActLedger
          .filter((l) => new Date(l.created_at).getTime() >= sinceMs)
          .reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0);

      const calc = computeRewardScoreAndMicroBmc({
        activityConfig,
        qualityScore: qualityScore ?? event.quality_score ?? 1.0,
        verificationScore,
        impactMultiplier: impactMultiplier ?? event.impact_multiplier ?? 1.0,
        remainingBudgetMicroBmc,
        userDailyMicroBmc: sumSince(dayAgo),
        userWeeklyMicroBmc: sumSince(weekAgo),
        userMonthlyMicroBmc: sumSince(monthAgo),
        userTotalMicroBmc: userActLedger.reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0)
      });

      if (calc.amountMicroBmc <= 0) {
        throw Object.assign(
          new Error(`Cannot approve reward: ${calc.cappedReason || 'BUDGET_OR_CAP_EXCEEDED'}`),
          { statusCode: 409, code: calc.cappedReason || 'BUDGET_EXCEEDED' }
        );
      }

      const verifiedEvent = {
        ...event,
        status: 'VERIFIED',
        reviewer_id: actor.id || actor.uid,
        verified_at: nowIso
      };
      await tx.setDoc('reward_events', eventId, verifiedEvent);

      const scoreId = tx.nextId('scr');
      await tx.setDoc('reward_scores', scoreId, {
        id: scoreId,
        event_id: eventId,
        user_id: event.user_id,
        base_weight: activityConfig.weight_bps / 10000,
        quality_score: qualityScore ?? event.quality_score ?? 1.0,
        verification_score: verificationScore,
        impact_multiplier: impactMultiplier ?? event.impact_multiplier ?? 1.0,
        final_score: calc.rewardScore,
        calculated_micro_bmc: calc.amountMicroBmc,
        created_at: nowIso
      });

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: event.user_id,
        activity_type: event.activity_type,
        event_id: eventId,
        entry_type: 'CREDIT',
        amount_micro_bmc: calc.amountMicroBmc,
        status: 'APPROVED',
        reference_id: event.idempotency_key,
        created_at: nowIso
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      await tx.setDoc('reward_allocations', allocId, {
        ...allocation,
        spent_micro_bmc: (allocation?.spent_micro_bmc || 0) + calc.amountMicroBmc,
        updated_at: nowIso
      });

      await tx.setDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id, {
        ...program,
        spent_budget_micro_bmc: (program?.spent_budget_micro_bmc || 0) + calc.amountMicroBmc
      });

      await tx.setDoc('reward_admin_logs', tx.nextId('log'), {
        admin_id: actor.id || actor.uid,
        admin_role: actor.bamboonomicRole || actor.role || 'REVIEWER',
        action: 'EVENT_VERIFIED_AND_CREDITED',
        target_id: eventId,
        previous_value: 'PENDING_REVIEW',
        new_value: `VERIFIED (+${calc.amountMicroBmc} microBMC)`,
        reason: reason || 'Verified',
        created_at: nowIso
      });

      return { event: verifiedEvent, ledgerEntry };
    });
  };

  const requestClaim = async ({ userId, amountMicroBmc = null, idempotencyKey = null }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });

    const claimKey = idempotencyKey || `claim:${userId}:${Date.now()}`;

    return store.runTransaction(async (tx) => {
      const [userDoc, program, existingClaims, userLedger] = await Promise.all([
        tx.getDoc('users', userId),
        tx.getDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id),
        tx.listDocs('reward_claims', (c) => c.idempotency_key === claimKey),
        tx.listDocs('reward_ledger', (l) => l.user_id === userId)
      ]);

      if (existingClaims.length > 0) {
        return { duplicate: true, claim: existingClaims[0] };
      }

      if (!userDoc || !userDoc.walletAddress) {
        throw Object.assign(new Error('Existing BaMbooChain wallet association not found for user.'), { statusCode: 400 });
      }

      let approvedMicro = 0;
      let reversedMicro = 0;
      let claimedDebitMicro = 0;
      for (const entry of userLedger) {
        if (entry.entry_type === 'CREDIT' && entry.status === 'APPROVED') {
          approvedMicro += Math.trunc(Number(entry.amount_micro_bmc) || 0);
        } else if (entry.entry_type === 'REVERSAL') {
          reversedMicro += Math.trunc(Number(entry.amount_micro_bmc) || 0);
        } else if (entry.entry_type === 'CLAIM_DEBIT') {
          claimedDebitMicro += Math.trunc(Number(entry.amount_micro_bmc) || 0);
        }
      }
      const claimableMicro = Math.max(0, Math.max(0, approvedMicro - reversedMicro) - claimedDebitMicro);

      const minClaim = program?.min_claim_micro_bmc || INITIAL_PROGRAM_CONFIG.min_claim_micro_bmc;
      const requested = amountMicroBmc != null ? Math.trunc(Number(amountMicroBmc)) : claimableMicro;

      if (requested < minClaim) {
        throw Object.assign(new Error(`Minimum claim is ${minClaim} micro-BMC.`), { statusCode: 400 });
      }
      if (requested > claimableMicro) {
        throw Object.assign(new Error('Insufficient claimable reward balance.'), { statusCode: 409 });
      }

      const claimId = tx.nextId('clm');
      const ledgerId = tx.nextId('ldg');
      const nowIso = new Date().toISOString();
      const claimRecord = {
        id: claimId,
        user_id: userId,
        wallet_address: userDoc.walletAddress,
        amount_micro_bmc: requested,
        status: 'PENDING',
        idempotency_key: claimKey,
        created_at: nowIso,
        approved_at: null
      };

      await tx.setDoc('reward_claims', claimId, claimRecord);
      await tx.setDoc('reward_ledger', ledgerId, {
        id: ledgerId,
        user_id: userId,
        activity_type: 'CLAIM',
        event_id: claimId,
        entry_type: 'CLAIM_DEBIT',
        amount_micro_bmc: requested,
        status: 'APPROVED',
        reference_id: claimKey,
        created_at: nowIso
      });

      return { duplicate: false, claim: claimRecord };
    });
  };

  const approveAndQueuePayout = async ({ actor, claimId, blockchainClient = null }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'TREASURY')) {
      throw Object.assign(new Error('Forbidden: Treasury or Admin role required for payout execution'), { statusCode: 403 });
    }
    if (!blockchainClient || typeof blockchainClient.submitTransfer !== 'function' || blockchainClient.isMock === true) {
      throw Object.assign(new Error('ONCHAIN_PAYOUT_DISABLED'), {
        statusCode: 503,
        code: 'ONCHAIN_PAYOUT_DISABLED'
      });
    }

    const claim = await store.getDoc('reward_claims', claimId);
    if (!claim) throw Object.assign(new Error('Claim not found'), { statusCode: 404 });
    if (claim.status === 'PAID') {
      const existingPayouts = await store.listDocs('reward_payouts', (p) => p.claim_id === claimId);
      return { duplicate: true, claim, payout: existingPayouts[0] || null };
    }

    const nowIso = new Date().toISOString();
    const payoutId = store.nextId('pay');

    // Submit via verified Stage 2 Treasury Signer adapter
    const txRes = await blockchainClient.submitTransfer({
      walletAddress: claim.wallet_address,
      amountMicroBmc: claim.amount_micro_bmc,
      claimId
    });

    if (txRes?.transactionHash && /^0xmock_/i.test(String(txRes.transactionHash))) {
      throw Object.assign(new Error('ONCHAIN_PAYOUT_DISABLED'), {
        statusCode: 503,
        code: 'ONCHAIN_PAYOUT_DISABLED'
      });
    }

    if (!txRes.submitted || !txRes.confirmed) {
      const failedPayout = {
        id: payoutId,
        claim_id: claimId,
        user_id: claim.user_id,
        wallet_address: claim.wallet_address,
        amount_micro_bmc: claim.amount_micro_bmc,
        network: BMC_CONTRACT_CONFIG.network,
        contract_address: BMC_CONTRACT_CONFIG.address,
        transaction_hash: txRes.transactionHash || null,
        status: 'FAILED',
        confirmation_count: txRes.confirmationCount || 0,
        error: txRes.error || 'Transfer not confirmed',
        created_at: nowIso,
        confirmed_at: null
      };
      await store.setDoc('reward_payouts', payoutId, failedPayout);
      await store.setDoc('reward_claims', claimId, { ...claim, status: 'FAILED' });
      return { duplicate: false, claim: { ...claim, status: 'FAILED' }, payout: failedPayout };
    }

    const confirmedPayout = {
      id: payoutId,
      claim_id: claimId,
      user_id: claim.user_id,
      wallet_address: claim.wallet_address,
      amount_micro_bmc: claim.amount_micro_bmc,
      network: BMC_CONTRACT_CONFIG.network,
      contract_address: BMC_CONTRACT_CONFIG.address,
      transaction_hash: txRes.transactionHash,
      status: 'CONFIRMED',
      confirmation_count: txRes.confirmationCount || 1,
      created_at: nowIso,
      confirmed_at: nowIso
    };
    const paidClaim = {
      ...claim,
      status: 'PAID',
      approved_by: actor.id || actor.uid,
      approved_at: nowIso
    };

    await store.setDoc('reward_payouts', payoutId, confirmedPayout);
    await store.setDoc('reward_claims', claimId, paidClaim);
    await store.setDoc('reward_admin_logs', store.nextId('log'), {
      admin_id: actor.id || actor.uid,
      admin_role: actor.bamboonomicRole || actor.role || 'TREASURY',
      action: 'CLAIM_PAYOUT_CONFIRMED',
      target_id: claimId,
      previous_value: claim.status,
      new_value: `PAID (${txRes.transactionHash})`,
      reason: 'Payout confirmed',
      created_at: nowIso
    });

    return { duplicate: false, claim: paidClaim, payout: confirmedPayout };
  };

  const reverseLedgerEntry = async ({ actor, ledgerId, reason }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'REWARD_MANAGER')) {
      throw Object.assign(new Error('Forbidden: Reward Manager or Admin role required'), { statusCode: 403 });
    }

    return store.runTransaction(async (tx) => {
      const original = await tx.getDoc('reward_ledger', ledgerId);
      if (!original) throw Object.assign(new Error('Ledger entry not found'), { statusCode: 404 });
      if (original.entry_type !== 'CREDIT' || original.status === 'REVERSED') {
        throw Object.assign(new Error('Ledger entry already reversed or not reversible'), { statusCode: 409 });
      }

      const nowIso = new Date().toISOString();
      const reversalId = tx.nextId('rev');
      const reversalEntry = {
        id: reversalId,
        user_id: original.user_id,
        activity_type: original.activity_type,
        event_id: original.event_id,
        entry_type: 'REVERSAL',
        amount_micro_bmc: original.amount_micro_bmc,
        status: 'APPROVED',
        reference_id: ledgerId,
        reason: reason || 'Admin adjustment reversal',
        created_at: nowIso
      };

      await tx.setDoc('reward_ledger', ledgerId, { ...original, status: 'REVERSED' });
      await tx.setDoc('reward_ledger', reversalId, reversalEntry);
      await tx.setDoc('reward_admin_logs', tx.nextId('log'), {
        admin_id: actor.id || actor.uid,
        admin_role: actor.bamboonomicRole || actor.role || 'REWARD_MANAGER',
        action: 'LEDGER_REVERSAL',
        target_id: ledgerId,
        previous_value: `CREDIT:${original.amount_micro_bmc}`,
        new_value: `REVERSED:${reversalId}`,
        reason: reason || 'Reversal',
        created_at: nowIso
      });

      return { original: { ...original, status: 'REVERSED' }, reversalEntry };
    });
  };

  const updateAllocation = async ({ actor, activityType, weightBps, allocatedMicroBmc, reason }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'REWARD_MANAGER')) {
      throw Object.assign(new Error('Forbidden: Reward Manager or Admin role required'), { statusCode: 403 });
    }

    const act = await store.getDoc('reward_activity_types', activityType);
    if (!act) throw Object.assign(new Error('Activity type not found'), { statusCode: 404 });

    const allocId = `${INITIAL_PROGRAM_CONFIG.id}_${activityType}`;
    const prevAlloc = await store.getDoc('reward_allocations', allocId);
    const nowIso = new Date().toISOString();

    const updatedAct = {
      ...act,
      weight_bps: weightBps !== undefined ? Number(weightBps) : act.weight_bps
    };
    const updatedAlloc = {
      ...prevAlloc,
      weight_bps: updatedAct.weight_bps,
      allocated_micro_bmc: allocatedMicroBmc !== undefined ? Math.trunc(Number(allocatedMicroBmc)) : prevAlloc.allocated_micro_bmc,
      updated_by: actor.id || actor.uid,
      updated_at: nowIso
    };

    await store.setDoc('reward_activity_types', activityType, updatedAct);
    await store.setDoc('reward_allocations', allocId, updatedAlloc);
    await store.setDoc('reward_admin_logs', store.nextId('log'), {
      admin_id: actor.id || actor.uid,
      admin_role: actor.bamboonomicRole || actor.role || 'REWARD_MANAGER',
      action: 'ALLOCATION_UPDATED',
      target_id: activityType,
      previous_value: JSON.stringify({ weight_bps: act.weight_bps, allocated_micro_bmc: prevAlloc?.allocated_micro_bmc }),
      new_value: JSON.stringify({ weight_bps: updatedAlloc.weight_bps, allocated_micro_bmc: updatedAlloc.allocated_micro_bmc }),
      reason: reason || 'Allocation policy update',
      created_at: nowIso
    });

    return { activityType: updatedAct, allocation: updatedAlloc };
  };

  const linkExternalWallet = async ({
    userId,
    walletAddress,
    signature,
    nonce,
    verifySignatureFn = verifyMessage
  }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    if (!walletAddress || !/^0x[a-fA-F0-9]{40}$/.test(walletAddress)) {
      throw Object.assign(new Error('Invalid EVM wallet address format.'), { statusCode: 400 });
    }
    if (!signature || !nonce) {
      throw Object.assign(new Error('Signature and challenge nonce are required.'), { statusCode: 400 });
    }

    const challengeMessage = buildWalletChallengeMessage({ userId, walletAddress, nonce });
    let recovered;
    try {
      recovered = verifySignatureFn(challengeMessage, signature);
    } catch {
      throw Object.assign(new Error('Invalid wallet signature.'), { statusCode: 401 });
    }
    if (!recovered || recovered.toLowerCase() !== walletAddress.toLowerCase()) {
      throw Object.assign(new Error('Wallet signature does not match claimed address.'), { statusCode: 401 });
    }

    return store.runTransaction(async (tx) => {
      const allUsers = await tx.listDocs('users');
      const conflict = allUsers.find(
        (u) =>
          u.id !== userId &&
          u.verifiedExternalWallet &&
          u.verifiedExternalWallet.toLowerCase() === walletAddress.toLowerCase()
      );
      if (conflict) {
        throw Object.assign(new Error('This external wallet is already verified on another account.'), {
          statusCode: 409,
          code: 'WALLET_ALREADY_LINKED'
        });
      }

      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User profile not found.'), { statusCode: 404 });

      const updatedUser = {
        ...userDoc,
        verifiedExternalWallet: walletAddress,
        externalWalletVerifiedBySignature: true,
        walletStatus: WALLET_STATUS.EXTERNAL_CONNECTED,
        walletVerifiedAt: new Date().toISOString()
      };
      // Preserve existing userDoc.walletAddress untouched
      await tx.setDoc('users', userId, updatedUser);
      return resolveWalletStatus(updatedUser);
    });
  };

  const reconcileReferral = async ({ referrerUserId, referredUserId }) => {
    await ensureInitialized();
    if (!referrerUserId || !referredUserId) {
      throw Object.assign(new Error('Both referrerUserId and referredUserId are required.'), { statusCode: 400 });
    }
    if (referrerUserId === referredUserId) {
      throw Object.assign(new Error('Self-referral is not permitted.'), { statusCode: 409, code: 'SELF_REFERRAL_BLOCKED' });
    }

    return store.runTransaction(async (tx) => {
      const referrerDoc = await tx.getDoc('users', referrerUserId);
      const referredDoc = await tx.getDoc('users', referredUserId);
      if (!referrerDoc || !referredDoc) {
        throw Object.assign(new Error('Referrer or referred user not found.'), { statusCode: 404 });
      }

      // Prevent circular referral (if referred user already referred referrer)
      if (referrerDoc.referredBy && (referrerDoc.referredBy === referredUserId || referrerDoc.referredBy === referredDoc.username)) {
        throw Object.assign(new Error('Circular referral is not permitted.'), { statusCode: 409, code: 'CIRCULAR_REFERRAL_BLOCKED' });
      }

      // Check if historical AuthContext referral was already credited
      const claimedList = Array.isArray(referrerDoc.claimedReferrals) ? referrerDoc.claimedReferrals : [];
      if (claimedList.includes(referredUserId)) {
        return { alreadyCredited: true, source: 'LEGACY_CLAIMED_REFERRALS', event: null };
      }

      const allEvents = await tx.listDocs('reward_events', (e) => e.activity_type === 'ACT03' && e.status !== 'REJECTED');
      const existingRefEvent = allEvents.find((e) => e.event_payload?.referred_user_id === referredUserId);
      if (existingRefEvent) {
        return { alreadyCredited: true, source: 'BAMBOONOMIC_ACT03', event: existingRefEvent };
      }

      const eventId = tx.nextId('evt');
      const nowIso = new Date().toISOString();
      const idempotencyKey = buildIdempotencyKey({
        activityType: 'ACT03',
        sourceModule: 'ReferralReconciler',
        sourceRecordId: referredUserId,
        userId: referrerUserId
      });

      const eventRecord = {
        id: eventId,
        user_id: referrerUserId,
        activity_type: 'ACT03',
        source_module: 'ReferralReconciler',
        source_record_id: referredUserId,
        idempotency_key: idempotencyKey,
        event_payload: { referred_user_id: referredUserId, legacy_amount_bmc: 0.5 },
        evidence_ref: `referral:${referredUserId}`,
        quality_score: 1.0,
        impact_multiplier: 1.0,
        status: 'PENDING_REVIEW',
        created_at: nowIso,
        verified_at: null
      };

      await tx.setDoc('reward_events', eventId, eventRecord);
      return { alreadyCredited: false, event: eventRecord };
    });
  };

  const getReconciliationReport = async (userId = null) => {
    await ensureInitialized();
    const [users, ledger, claims, payouts] = await Promise.all([
      userId ? [await store.getDoc('users', userId)].filter(Boolean) : store.listDocs('users'),
      store.listDocs('reward_ledger', userId ? (l) => l.user_id === userId : null),
      store.listDocs('reward_claims', userId ? (c) => c.user_id === userId : null),
      store.listDocs('reward_payouts', userId ? (p) => p.user_id === userId : null)
    ]);

    return users.map((u) => {
      const uid = u.id;
      const uLedger = ledger.filter((l) => l.user_id === uid);
      const uClaims = claims.filter((c) => c.user_id === uid);
      const uPayouts = payouts.filter((p) => p.user_id === uid);
      const walletInfo = resolveWalletStatus(u);

      const approvedMicro = uLedger
        .filter((l) => l.entry_type === 'CREDIT' && l.status === 'APPROVED')
        .reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0);
      const reversedMicro = uLedger
        .filter((l) => l.entry_type === 'REVERSAL')
        .reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0);
      const claimDebitMicro = uLedger
        .filter((l) => l.entry_type === 'CLAIM_DEBIT')
        .reduce((s, l) => s + Math.trunc(Number(l.amount_micro_bmc) || 0), 0);
      const confirmedPayoutMicro = uPayouts
        .filter((p) => p.status === 'CONFIRMED')
        .reduce((s, p) => s + Math.trunc(Number(p.amount_micro_bmc) || 0), 0);

      return {
        user_id: uid,
        wallet_status: walletInfo.status,
        internal_wallet_address: u.walletAddress || '',
        verified_external_wallet: u.verifiedExternalWallet || '',
        internal_bmc_balance_micro: toMicroBmc(u.bmcBalance || 0),
        bamboonomic_net_approved_micro: Math.max(0, approvedMicro - reversedMicro),
        bamboonomic_claimable_micro: Math.max(0, approvedMicro - reversedMicro - claimDebitMicro),
        bamboonomic_confirmed_payout_micro: confirmedPayoutMicro,
        claims_count: uClaims.length,
        legacy_transactions_count: Array.isArray(u.transactions) ? u.transactions.length : 0
      };
    });
  };

  const ALLOWED_DAILY_MISSIONS = {
    daily_login: 0.5,
    read_academy: 1.0,
    plant_bamboo: 2.0,
    share_post: 0.5,
    vote_dao: 1.0,
    verify_data: 1.5
  };

  const executeSpend = async ({ userId, amountBmc, description = 'BMC Spend', category = 'Spend', idempotencyKey }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    const amt = Number(amountBmc);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw Object.assign(new Error('Invalid spend amount.'), { statusCode: 400 });
    }
    const amtMicro = toMicroBmc(amt);
    const key = idempotencyKey || `spend:${userId}:${Date.now()}`;

    return store.runTransaction(async (tx) => {
      const existing = await tx.listDocs('reward_ledger', (l) => l.reference_id === key);
      if (existing.length > 0) {
        const u = await tx.getDoc('users', userId);
        return { duplicate: true, balance: u?.bmcBalance || 0, ledgerEntry: existing[0] };
      }

      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User not found'), { statusCode: 404 });

      const currentMicro = toMicroBmc(userDoc.bmcBalance || 0);
      if (currentMicro < amtMicro) {
        throw Object.assign(new Error('Insufficient BMC balance.'), { statusCode: 409, code: 'INSUFFICIENT_BALANCE' });
      }

      const nowIso = new Date().toISOString();
      const newBalance = Number(((currentMicro - amtMicro) / 1_000_000).toFixed(6));
      const newTx = {
        id: tx.nextId('tx_spn'),
        type: category,
        amount: `-${amt}`,
        date: nowIso.split('T')[0],
        status: 'Selesai',
        description
      };

      await tx.setDoc('users', userId, {
        ...userDoc,
        bmcBalance: newBalance,
        transactions: [newTx, ...(userDoc.transactions || [])]
      });

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: userId,
        activity_type: 'INTERNAL_SPEND',
        event_id: newTx.id,
        entry_type: 'SPEND_DEBIT',
        amount_micro_bmc: amtMicro,
        status: 'APPROVED',
        reference_id: key,
        created_at: nowIso
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      return { duplicate: false, balance: newBalance, transaction: newTx, ledgerEntry };
    });
  };

  const executeStake = async ({ userId, amountBmc, role = 'Validator', kodibaTier = null, idempotencyKey }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    const amt = Number(amountBmc);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw Object.assign(new Error('Invalid stake amount.'), { statusCode: 400 });
    }
    const amtMicro = toMicroBmc(amt);
    const key = idempotencyKey || `stake:${userId}:${kodibaTier || role}:${Date.now()}`;

    return store.runTransaction(async (tx) => {
      const existing = await tx.listDocs('reward_ledger', (l) => l.reference_id === key);
      if (existing.length > 0) {
        const u = await tx.getDoc('users', userId);
        return { duplicate: true, balance: u?.bmcBalance || 0, stakedBalance: u?.stakedBalance || 0, ledgerEntry: existing[0] };
      }

      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User not found'), { statusCode: 404 });

      const currentMicro = toMicroBmc(userDoc.bmcBalance || 0);
      const stakedMicro = toMicroBmc(userDoc.stakedBalance || 0);
      if (currentMicro < amtMicro) {
        throw Object.assign(new Error('Insufficient BMC balance for staking.'), { statusCode: 409, code: 'INSUFFICIENT_BALANCE' });
      }

      const nowIso = new Date().toISOString();
      const newBalance = Number(((currentMicro - amtMicro) / 1_000_000).toFixed(6));
      const newStaked = Number(((stakedMicro + amtMicro) / 1_000_000).toFixed(6));
      const desc = kodibaTier ? `Staking ${amt} BMC for ${kodibaTier} KoDiBa` : `Staking ${amt} BMC for ${role} Role`;

      const newTx = {
        id: tx.nextId('tx_stk'),
        type: 'Stake',
        amount: `-${amt}`,
        date: nowIso.split('T')[0],
        status: 'Selesai',
        description: desc
      };

      const updatedUser = {
        ...userDoc,
        bmcBalance: newBalance,
        stakedBalance: newStaked,
        isValidator: role === 'Validator' ? true : Boolean(userDoc.isValidator),
        ...(kodibaTier ? { kodibaTier } : {}),
        transactions: [newTx, ...(userDoc.transactions || [])]
      };
      await tx.setDoc('users', userId, updatedUser);

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: userId,
        activity_type: kodibaTier ? 'ACT04_KODIBA_STAKE' : 'INTERNAL_STAKE',
        event_id: newTx.id,
        entry_type: 'STAKE_LOCK',
        amount_micro_bmc: amtMicro,
        status: 'APPROVED',
        reference_id: key,
        created_at: nowIso
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      return { duplicate: false, balance: newBalance, stakedBalance: newStaked, transaction: newTx, ledgerEntry };
    });
  };

  const executeGift = async ({ senderId, targetUserId, amountBmc, description = 'Gift BMC', idempotencyKey }) => {
    await ensureInitialized();
    if (!senderId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    if (!targetUserId) throw Object.assign(new Error('Invalid recipient.'), { statusCode: 400 });
    if (senderId === targetUserId) {
      throw Object.assign(new Error('Self-gifting is not permitted.'), { statusCode: 409, code: 'SELF_GIFT_BLOCKED' });
    }
    const amt = Number(amountBmc);
    if (!Number.isFinite(amt) || amt <= 0) {
      throw Object.assign(new Error('Invalid gift amount.'), { statusCode: 400 });
    }
    const amtMicro = toMicroBmc(amt);
    const key = idempotencyKey || `gift:${senderId}:${targetUserId}:${Date.now()}`;

    return store.runTransaction(async (tx) => {
      const existing = await tx.listDocs('reward_ledger', (l) => l.reference_id === key);
      if (existing.length > 0) {
        return { duplicate: true, ledgerEntry: existing[0] };
      }

      const senderDoc = await tx.getDoc('users', senderId);
      const receiverDoc = await tx.getDoc('users', targetUserId);
      if (!senderDoc) throw Object.assign(new Error('Sender not found.'), { statusCode: 404 });
      if (!receiverDoc) throw Object.assign(new Error('Target recipient does not exist.'), { statusCode: 404, code: 'INVALID_RECIPIENT' });

      const senderMicro = toMicroBmc(senderDoc.bmcBalance || 0);
      if (senderMicro < amtMicro) {
        throw Object.assign(new Error('Insufficient BMC balance for gift.'), { statusCode: 409, code: 'INSUFFICIENT_BALANCE' });
      }

      const receiverMicro = toMicroBmc(receiverDoc.bmcBalance || 0);
      const nowIso = new Date().toISOString();
      const newSenderBal = Number(((senderMicro - amtMicro) / 1_000_000).toFixed(6));
      const newReceiverBal = Number(((receiverMicro + amtMicro) / 1_000_000).toFixed(6));

      const senderTx = {
        id: tx.nextId('tx_gs'),
        type: 'Send',
        amount: `-${amt}`,
        date: nowIso.split('T')[0],
        status: 'Selesai',
        description: `Mengirim Gift ke @${receiverDoc.username || targetUserId}: ${description}`
      };
      const receiverTx = {
        id: tx.nextId('tx_gr'),
        type: 'Receive',
        amount: `+${amt}`,
        date: nowIso.split('T')[0],
        status: 'Selesai',
        description: `Menerima Gift dari @${senderDoc.username || senderId}: ${description}`
      };

      await tx.setDoc('users', senderId, {
        ...senderDoc,
        bmcBalance: newSenderBal,
        transactions: [senderTx, ...(senderDoc.transactions || [])]
      });
      await tx.setDoc('users', targetUserId, {
        ...receiverDoc,
        bmcBalance: newReceiverBal,
        transactions: [receiverTx, ...(receiverDoc.transactions || [])]
      });

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: senderId,
        activity_type: 'ACT12_GIFT',
        event_id: senderTx.id,
        entry_type: 'GIFT_TRANSFER',
        amount_micro_bmc: amtMicro,
        status: 'APPROVED',
        reference_id: key,
        created_at: nowIso
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      return { duplicate: false, senderBalance: newSenderBal, receiverBalance: newReceiverBal, senderTx, receiverTx, ledgerEntry };
    });
  };

  const executeDailyMission = async ({ userId, missionId, requestedRewardBmc = null, idempotencyKey = null }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    if (!missionId) throw Object.assign(new Error('Missing missionId.'), { statusCode: 400 });

    const todayWib = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const key = idempotencyKey || `mission:${userId}:${todayWib}:${missionId}`;

    // Server-side reward lookup (caps untrusted requestedRewardBmc at 2.0 BMC max if unknown mission)
    const serverReward = ALLOWED_DAILY_MISSIONS[missionId] !== undefined
      ? ALLOWED_DAILY_MISSIONS[missionId]
      : Math.min(2.0, Math.max(0.1, Number(requestedRewardBmc) || 0.5));
    const rewardMicro = toMicroBmc(serverReward);

    return store.runTransaction(async (tx) => {
      const existing = await tx.listDocs('reward_ledger', (l) => l.reference_id === key);
      if (existing.length > 0) {
        throw Object.assign(new Error('Daily mission already claimed today.'), { statusCode: 409, code: 'DUPLICATE_MISSION' });
      }

      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User not found.'), { statusCode: 404 });

      const completedMap = userDoc.dao_missions_completed || {};
      const todayList = Array.isArray(completedMap[todayWib]) ? completedMap[todayWib] : [];
      if (todayList.includes(missionId)) {
        throw Object.assign(new Error('Daily mission already completed today.'), { statusCode: 409, code: 'DUPLICATE_MISSION' });
      }

      const currentMicro = toMicroBmc(userDoc.bmcBalance || 0);
      const newBalance = Number(((currentMicro + rewardMicro) / 1_000_000).toFixed(6));
      const newTx = {
        id: tx.nextId('tx_msn'),
        type: 'Earn',
        amount: `+${serverReward}`,
        date: todayWib,
        status: 'Selesai',
        description: `Misi Harian: ${missionId}`
      };

      await tx.setDoc('users', userId, {
        ...userDoc,
        bmcBalance: newBalance,
        dao_missions_completed: { ...completedMap, [todayWib]: [...todayList, missionId] },
        transactions: [newTx, ...(userDoc.transactions || [])]
      });

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: userId,
        activity_type: 'ACT13_DAILY_MISSION',
        event_id: newTx.id,
        entry_type: 'CREDIT',
        amount_micro_bmc: rewardMicro,
        status: 'APPROVED',
        reference_id: key,
        created_at: new Date().toISOString()
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      return { duplicate: false, rewardBmc: serverReward, balance: newBalance, transaction: newTx, ledgerEntry };
    });
  };

  const executeKnowledgeReward = async ({ actor, itemId }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'REVIEWER')) {
      throw Object.assign(new Error('Forbidden: Reviewer or Admin role required.'), { statusCode: 403 });
    }
    const item = await store.getDoc('knowledge_items', itemId);
    if (!item) throw Object.assign(new Error('Knowledge item not found.'), { statusCode: 404 });
    const contributorId = item.createdBy;
    if (!contributorId || contributorId === 'guest') {
      return { credited: false, reason: 'GUEST_CONTRIBUTOR' };
    }

    const key = `kb_reward:${itemId}`;
    const rewardBmc = 25.0;
    const rewardMicro = toMicroBmc(rewardBmc);

    return store.runTransaction(async (tx) => {
      const existing = await tx.listDocs('reward_ledger', (l) => l.reference_id === key);
      if (existing.length > 0) {
        return { duplicate: true, credited: false, ledgerEntry: existing[0] };
      }

      const userDoc = await tx.getDoc('users', contributorId);
      if (!userDoc) return { credited: false, reason: 'USER_NOT_FOUND' };

      const currentMicro = toMicroBmc(userDoc.bmcBalance || 0);
      const newBalance = Number(((currentMicro + rewardMicro) / 1_000_000).toFixed(6));
      const todayWib = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
      const newTx = {
        id: tx.nextId('tx_kb'),
        type: 'Earn',
        amount: `+${rewardBmc}`,
        date: todayWib,
        status: 'Selesai',
        description: 'Reward Kontribusi Pengetahuan (Bambupedia)'
      };

      await tx.setDoc('users', contributorId, {
        ...userDoc,
        bmcBalance: newBalance,
        transactions: [newTx, ...(userDoc.transactions || [])]
      });

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: contributorId,
        activity_type: 'ACT05',
        event_id: itemId,
        entry_type: 'CREDIT',
        amount_micro_bmc: rewardMicro,
        status: 'APPROVED',
        reference_id: key,
        created_at: new Date().toISOString()
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      return { duplicate: false, credited: true, rewardBmc, ledgerEntry };
    });
  };

  const EVENT_REWARD_TABLE = {
    REGISTER: { points: 20, bmc: 1.0, label: 'Pendaftaran Event' },
    ATTEND: { points: 10, bmc: 0.5, label: 'Kehadiran Terverifikasi' },
    ORGANIZE: { points: 50, bmc: 5.0, label: 'Inisiator Event Komunitas' }
  };

  const executeEventReward = async ({ userId, actionType, eventId, eventTitle = '' }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    const rule = EVENT_REWARD_TABLE[actionType];
    if (!rule) throw Object.assign(new Error(`Invalid event actionType: ${actionType}`), { statusCode: 400 });
    if (!eventId) throw Object.assign(new Error('Missing eventId'), { statusCode: 400 });

    const key = `event_rwd:${actionType}:${eventId}:${userId}`;
    const rewardMicro = toMicroBmc(rule.bmc);

    return store.runTransaction(async (tx) => {
      const existing = await tx.listDocs('reward_ledger', (l) => l.reference_id === key);
      if (existing.length > 0) {
        return { duplicate: true, credited: false, ledgerEntry: existing[0] };
      }

      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User not found'), { statusCode: 404 });

      const currentMicro = toMicroBmc(userDoc.bmcBalance || 0);
      const newBalance = Number(((currentMicro + rewardMicro) / 1_000_000).toFixed(6));
      const newPoints = (Number(userDoc.points) || 0) + rule.points;
      const nowIso = new Date().toISOString();
      const newTx = {
        id: tx.nextId('tx_ev'),
        type: 'Earn',
        title: `${rule.label}: ${eventTitle || eventId}`,
        amount: `+${rule.bmc.toFixed(1)} BMC`,
        points: `+${rule.points} Poin`,
        eventId,
        timestamp: nowIso
      };

      await tx.setDoc('users', userId, {
        ...userDoc,
        points: newPoints,
        bmcBalance: newBalance,
        transactions: [newTx, ...(userDoc.transactions || [])]
      });

      const ledgerId = tx.nextId('ldg');
      const ledgerEntry = {
        id: ledgerId,
        user_id: userId,
        activity_type: 'ACT15',
        event_id: String(eventId),
        entry_type: 'CREDIT',
        amount_micro_bmc: rewardMicro,
        status: 'APPROVED',
        reference_id: key,
        created_at: nowIso
      };
      await tx.setDoc('reward_ledger', ledgerId, ledgerEntry);

      return { duplicate: false, credited: true, balance: newBalance, points: newPoints, transaction: newTx, ledgerEntry };
    });
  };

  const executeLoginReferralClaim = async ({ userId }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });

    return store.runTransaction(async (tx) => {
      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User not found'), { statusCode: 404 });

      const myUsername = String(userDoc.username || '').toLowerCase();
      if (!myUsername) return { claimedCount: 0, totalBonusBmc: 0, newClaimedIds: [], newTxList: [] };

      const claimedReferrals = Array.isArray(userDoc.claimedReferrals) ? userDoc.claimedReferrals : [];
      const allUsers = await tx.listDocs('users');

      const newClaimedIds = [];
      const newTxList = [];
      let totalBonusMicro = 0;
      const bonusPerRefMicro = toMicroBmc(0.5);
      const nowIso = new Date().toISOString();
      const dateStr = nowIso.split('T')[0];

      for (const candidate of allUsers) {
        if (!candidate || candidate.id === userId) continue; // block self-referral
        if (String(candidate.referredBy || '').toLowerCase() !== myUsername) continue;
        if (claimedReferrals.includes(candidate.id) || newClaimedIds.includes(candidate.id)) continue;
        // block circular referral
        if (userDoc.referredBy && String(userDoc.referredBy).toLowerCase() === String(candidate.username || '').toLowerCase()) continue;

        newClaimedIds.push(candidate.id);
        totalBonusMicro += bonusPerRefMicro;
        const newTx = {
          id: tx.nextId('tx_ref'),
          type: 'Earn',
          amount: '+0.5',
          date: dateStr,
          status: 'Selesai',
          description: `Bonus Referral (Mendaftar: ${candidate.username || candidate.id})`
        };
        newTxList.push(newTx);

        const ledgerId = tx.nextId('ldg');
        await tx.setDoc('reward_ledger', ledgerId, {
          id: ledgerId,
          user_id: userId,
          activity_type: 'ACT03',
          event_id: candidate.id,
          entry_type: 'CREDIT',
          amount_micro_bmc: bonusPerRefMicro,
          status: 'APPROVED',
          reference_id: `ref_claim:${userId}:${candidate.id}`,
          created_at: nowIso
        });
      }

      if (newClaimedIds.length === 0) {
        return { claimedCount: 0, totalBonusBmc: 0, newClaimedIds: [], newTxList: [] };
      }

      const currentMicro = toMicroBmc(userDoc.bmcBalance || 0);
      const newBalance = Number(((currentMicro + totalBonusMicro) / 1_000_000).toFixed(6));
      const totalBonusBmc = Number((totalBonusMicro / 1_000_000).toFixed(6));

      await tx.setDoc('users', userId, {
        ...userDoc,
        bmcBalance: newBalance,
        claimedReferrals: [...claimedReferrals, ...newClaimedIds],
        transactions: [...newTxList, ...(userDoc.transactions || [])]
      });

      return {
        claimedCount: newClaimedIds.length,
        totalBonusBmc,
        balance: newBalance,
        newClaimedIds,
        newTxList
      };
    });
  };

  const executeValidationApproval = async ({
    actor,
    validationId,
    submitterReward = 0,
    plantingId = null,
    submitterId = null
  }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'REVIEWER')) {
      throw Object.assign(new Error('Forbidden: Validator or Admin role required.'), { statusCode: 403 });
    }
    if (!validationId) throw Object.assign(new Error('Missing validationId'), { statusCode: 400 });

    return store.runTransaction(async (tx) => {
      const valData = await tx.getDoc('validations', validationId);
      if (!valData) throw Object.assign(new Error('Validation task not found.'), { statusCode: 404 });
      if (valData.status !== 'pending') {
        throw Object.assign(new Error('Validation task already processed.'), { statusCode: 409 });
      }

      const isApproved = Number(submitterReward) > 0;
      const rewardAmount = isApproved ? Math.max(0, Number(submitterReward || valData.rewardAmount || 0)) : 0;
      const targetUserId = submitterId || valData.userId;
      const validatorId = actor.id || actor.uid;
      const validatorUsername = actor.username || 'validator';
      const nowIso = new Date().toISOString();
      const dateStr = nowIso.split('T')[0];

      // Firestore transactions require all reads before any writes.
      const shouldReadTargetUser = Boolean(targetUserId && targetUserId !== 'guest' && (valData.isKyc || (isApproved && rewardAmount > 0)));
      const subDoc = shouldReadTargetUser ? await tx.getDoc('users', targetUserId) : null;
      const pDoc = plantingId ? await tx.getDoc('plantings', plantingId) : null;
      const valUserDoc = isApproved && validatorId && validatorId !== targetUserId ? await tx.getDoc('users', validatorId) : null;

      await tx.setDoc('validations', validationId, {
        ...valData,
        status: isApproved ? 'approved' : 'rejected',
        approvedBy: validatorUsername,
        approvedAt: nowIso
      });

      if (subDoc) {
        const updatedTargetUser = { ...subDoc };
        if (valData.isKyc) {
          updatedTargetUser.kycStatus = isApproved ? 'verified' : 'rejected';
        }
        if (isApproved && rewardAmount > 0) {
          const rwdMicro = toMicroBmc(rewardAmount);
          const newSubBal = Number(((toMicroBmc(subDoc.bmcBalance || 0) + rwdMicro) / 1_000_000).toFixed(6));
          const subTx = {
            id: tx.nextId('tx_val_rwd'),
            type: 'Earn',
            amount: `+${rewardAmount}`,
            date: dateStr,
            status: 'Selesai',
            description: `Imbalan Validasi Data Laporan: ${valData.title || 'Observasi'}`
          };
          updatedTargetUser.bmcBalance = newSubBal;
          updatedTargetUser.transactions = [subTx, ...(subDoc.transactions || [])];

          const ldgId = tx.nextId('ldg');
          await tx.setDoc('reward_ledger', ldgId, {
            id: ldgId,
            user_id: targetUserId,
            activity_type: 'ACT06',
            event_id: validationId,
            entry_type: 'CREDIT',
            amount_micro_bmc: rwdMicro,
            status: 'APPROVED',
            reference_id: `val_rwd:${validationId}:${targetUserId}`,
            created_at: nowIso
          });
        }
        await tx.setDoc('users', targetUserId, updatedTargetUser);
      }

      if (pDoc && plantingId) {
        await tx.setDoc('plantings', plantingId, {
          ...pDoc,
          verified: isApproved,
          isVerified: isApproved,
          verifiedAt: isApproved ? nowIso : null
        });
      }

      if (valUserDoc && isApproved && validatorId && validatorId !== targetUserId) {
        const comMicro = toMicroBmc(0.05);
        const newValBal = Number(((toMicroBmc(valUserDoc.bmcBalance || 0) + comMicro) / 1_000_000).toFixed(6));
        const comTx = {
          id: tx.nextId('tx_val_com'),
          type: 'Earn',
          amount: '+0.05',
          date: dateStr,
          status: 'Selesai',
          description: `Komisi Verifikasi Laporan (${validationId})`
        };
        await tx.setDoc('users', validatorId, {
          ...valUserDoc,
          bmcBalance: newValBal,
          transactions: [comTx, ...(valUserDoc.transactions || [])]
        });
      }

      return { approved: isApproved, validationId, rewardAmount };
    });
  };

  const executeDailyCheckin = async ({ userId }) => {
    await ensureInitialized();
    if (!userId) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });

    const currentWibDay = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
    const rewards = [0.001, 0.002, 0.003, 0.004, 0.005, 0.006, 0.010];

    return store.runTransaction(async (tx) => {
      const userDoc = await tx.getDoc('users', userId);
      if (!userDoc) throw Object.assign(new Error('User not found.'), { statusCode: 404 });

      const lastCheckin = userDoc.lastCheckinDate || null;
      if (lastCheckin === currentWibDay) {
        throw Object.assign(new Error('Anda sudah melakukan Check-in hari ini!'), { statusCode: 409, code: 'ALREADY_CHECKED_IN' });
      }

      const lastTime = lastCheckin ? new Date(lastCheckin).getTime() : 0;
      const currTime = new Date(currentWibDay).getTime();
      const diffDays = Math.floor((currTime - lastTime) / 86400000);
      let nextStreak = 1;
      if (diffDays === 1) {
        nextStreak = (Number(userDoc.checkinStreak) || 0) + 1;
        if (nextStreak > 7) nextStreak = 1;
      }

      const amount = rewards[nextStreak - 1] || 0.001;
      const amountMicro = toMicroBmc(amount);
      const newBalance = Number(((toMicroBmc(userDoc.bmcBalance || 0) + amountMicro) / 1_000_000).toFixed(6));
      const newTx = {
        id: tx.nextId('tx_chk'),
        type: 'Earn',
        amount: `+${amount}`,
        date: currentWibDay,
        status: 'Selesai',
        description: `Daily Check-in Reward (Day ${nextStreak})`
      };

      await tx.setDoc('users', userId, {
        ...userDoc,
        lastCheckinDate: currentWibDay,
        checkinStreak: nextStreak,
        bmcBalance: newBalance,
        transactions: [newTx, ...(userDoc.transactions || [])]
      });

      const ledgerId = tx.nextId('ldg');
      await tx.setDoc('reward_ledger', ledgerId, {
        id: ledgerId,
        user_id: userId,
        activity_type: 'ACT13_CHECKIN',
        event_id: newTx.id,
        entry_type: 'CREDIT',
        amount_micro_bmc: amountMicro,
        status: 'APPROVED',
        reference_id: `checkin:${userId}:${currentWibDay}`,
        created_at: new Date().toISOString()
      });

      return { amount, nextStreak, balance: newBalance, transaction: newTx };
    });
  };

  const getAdminOverview = async ({ actor }) => {
    await ensureInitialized();
    if (!hasBamboonomicRole(actor, 'REVIEWER')) {
      throw Object.assign(new Error('Forbidden: Reviewer or Admin role required'), { statusCode: 403 });
    }
    const [program, activityTypes, allocations, events, ledger, claims, payouts, auditLogs] = await Promise.all([
      store.getDoc('reward_programs', INITIAL_PROGRAM_CONFIG.id),
      store.listDocs('reward_activity_types'),
      store.listDocs('reward_allocations'),
      store.listDocs('reward_events'),
      store.listDocs('reward_ledger'),
      store.listDocs('reward_claims'),
      store.listDocs('reward_payouts'),
      store.listDocs('reward_admin_logs')
    ]);
    return {
      program: program || INITIAL_PROGRAM_CONFIG,
      activityTypes: activityTypes.length ? activityTypes : INITIAL_ACTIVITY_TYPES,
      allocations,
      events,
      ledger,
      claims,
      payouts,
      auditLogs
    };
  };

  return {
    ensureInitialized,
    getUserBalanceSummary,
    getAdminOverview,
    submitEvent,
    verifyEvent,
    requestClaim,
    approveAndQueuePayout,
    reverseLedgerEntry,
    updateAllocation,
    linkExternalWallet,
    reconcileReferral,
    getReconciliationReport,
    executeSpend,
    executeStake,
    executeGift,
    executeDailyMission,
    executeKnowledgeReward,
    executeEventReward,
    executeLoginReferralClaim,
    executeValidationApproval,
    executeDailyCheckin
  };
};
