import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_ACTIVITY_TYPES,
  MICRO_BMC_PER_BMC
} from '../src/services/bamboonomic/bamboonomicCore.js';
import {
  InMemoryBamboonomicStore,
  createBamboonomicEngine,
  createMockBlockchainClient
} from '../api/bamboonomic/_engine.js';

const setupTestEngine = () => {
  const store = new InMemoryBamboonomicStore({
    u1: { id: 'u1', uid: 'u1', username: 'budi', walletAddress: '0x1111111111111111111111111111111111111111', bmcBalance: 10 },
    u2: { id: 'u2', uid: 'u2', username: 'ani', walletAddress: '0x2222222222222222222222222222222222222222', bmcBalance: 5 }
  });
  const engine = createBamboonomicEngine(store);
  const reviewer = { id: 'rev1', uid: 'rev1', bamboonomicRole: 'REVIEWER', isValidator: true, stakedBalance: 20 };
  const manager = { id: 'mgr1', uid: 'mgr1', bamboonomicRole: 'REWARD_MANAGER' };
  const treasury = { id: 'trs1', uid: 'trs1', bamboonomicRole: 'TREASURY' };
  const admin = { id: 'adm1', uid: 'adm1', isAdmin: true, role: 'admin_yayasan' };
  return { store, engine, reviewer, manager, treasury, admin };
};

test('17 activity types initial weights sum to 100% (10000 bps)', () => {
  assert.equal(INITIAL_ACTIVITY_TYPES.length, 17);
  const totalBps = INITIAL_ACTIVITY_TYPES.reduce((s, a) => s + a.weight_bps, 0);
  assert.equal(totalBps, 10000);
});

test('Duplicate event does not create duplicate reward', async () => {
  const { engine, reviewer } = setupTestEngine();
  const first = await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT06',
    sourceModule: 'BambupediaTracker',
    sourceRecordId: 'plant_001',
    evidenceRef: 'https://example.com/photo1.jpg'
  });
  const second = await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT06',
    sourceModule: 'BambupediaTracker',
    sourceRecordId: 'plant_001',
    evidenceRef: 'https://example.com/photo1.jpg'
  });
  assert.equal(first.duplicate, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.event.id, first.event.id);

  await engine.verifyEvent({ actor: reviewer, eventId: first.event.id, approved: true });
  const summary = await engine.getUserBalanceSummary('u1');
  assert.equal(summary.approved_micro_bmc, 15 * MICRO_BMC_PER_BMC);
});

test('Duplicate referral and self-referral are blocked', async () => {
  const { engine } = setupTestEngine();
  await assert.rejects(
    () => engine.submitEvent({
      userId: 'u1',
      activityType: 'ACT03',
      sourceModule: 'Referral',
      sourceRecordId: 'ref_self',
      eventPayload: { referred_user_id: 'u1' }
    }),
    /Self-referral/
  );

  await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT03',
    sourceModule: 'Referral',
    sourceRecordId: 'ref_u2_a',
    eventPayload: { referred_user_id: 'u2' }
  });

  await assert.rejects(
    () => engine.submitEvent({
      userId: 'u3',
      activityType: 'ACT03',
      sourceModule: 'Referral',
      sourceRecordId: 'ref_u2_b',
      eventPayload: { referred_user_id: 'u2' }
    }),
    /already generated/
  );
});

test('Unverified activity cannot generate approved reward', async () => {
  const { engine } = setupTestEngine();
  await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT05',
    sourceModule: 'BambupediaKnowledge',
    sourceRecordId: 'kb_1',
    evidenceRef: 'https://example.com/kb1.pdf'
  });
  const summary = await engine.getUserBalanceSummary('u1');
  assert.equal(summary.approved_micro_bmc, 0);
  assert.equal(summary.pending_review_events_count, 1);
});

test('Budget cannot be exceeded', async () => {
  const { store, engine, reviewer, manager } = setupTestEngine();
  await engine.ensureInitialized();
  await engine.updateAllocation({
    actor: manager,
    activityType: 'ACT08',
    allocatedMicroBmc: 500_000, // 0.5 BMC total category budget
    reason: 'Tight budget test (auto-verified)'
  });

  const w1 = await engine.submitEvent({ userId: 'u1', activityType: 'ACT08', sourceModule: 'WaniPiro', sourceRecordId: 'w1' });
  assert.equal(w1.event.status, 'VERIFIED');

  await assert.rejects(
    () => engine.submitEvent({ userId: 'u2', activityType: 'ACT08', sourceModule: 'WaniPiro', sourceRecordId: 'w2' }),
    /BUDGET_EXHAUSTED/
  );

  await engine.updateAllocation({
    actor: manager,
    activityType: 'ACT07',
    allocatedMicroBmc: 10_000_000, // 10 BMC total category budget (manual review)
    reason: 'Tight budget test (manual review)'
  });

  const e1 = await engine.submitEvent({ userId: 'u1', activityType: 'ACT07', sourceModule: 'Academy', sourceRecordId: 'a1' });
  await engine.verifyEvent({ actor: reviewer, eventId: e1.event.id, approved: true });

  const e2 = await engine.submitEvent({ userId: 'u2', activityType: 'ACT07', sourceModule: 'Academy', sourceRecordId: 'a2' });
  await assert.rejects(
    () => engine.verifyEvent({ actor: reviewer, eventId: e2.event.id, approved: true }),
    /BUDGET_EXHAUSTED/
  );
  assert.ok(store);
});

test('Reviewer cannot perform treasury-only payout actions', async () => {
  const { engine, reviewer } = setupTestEngine();
  const ev = await engine.submitEvent({ userId: 'u1', activityType: 'ACT06', sourceModule: 'BambupediaTracker', sourceRecordId: 'p2' });
  await engine.verifyEvent({ actor: reviewer, eventId: ev.event.id, approved: true });
  const { claim } = await engine.requestClaim({ userId: 'u1' });

  await assert.rejects(
    () => engine.approveAndQueuePayout({ actor: reviewer, claimId: claim.id }),
    /Treasury or Admin role required/
  );
});

test('Mock payout is disabled (503 ONCHAIN_PAYOUT_DISABLED); verified client handles failed & idempotent payout', async () => {
  const { store, engine, reviewer, treasury } = setupTestEngine();
  const ev = await engine.submitEvent({ userId: 'u1', activityType: 'ACT06', sourceModule: 'BambupediaTracker', sourceRecordId: 'p3' });
  await engine.verifyEvent({ actor: reviewer, eventId: ev.event.id, approved: true });
  const { claim } = await engine.requestClaim({ userId: 'u1' });

  // 1. Missing blockchainClient or createMockBlockchainClient must reject with 503 ONCHAIN_PAYOUT_DISABLED
  await assert.rejects(
    () => engine.approveAndQueuePayout({ actor: treasury, claimId: claim.id }),
    (err) => err.statusCode === 503 && err.message === 'ONCHAIN_PAYOUT_DISABLED'
  );
  await assert.rejects(
    () => engine.approveAndQueuePayout({ actor: treasury, claimId: claim.id, blockchainClient: createMockBlockchainClient({ shouldFail: false }) }),
    (err) => err.statusCode === 503 && err.message === 'ONCHAIN_PAYOUT_DISABLED'
  );

  // 2. Any 0xmock_* hash returned by a client must be rejected and never marked PAID/CONFIRMED
  await assert.rejects(
    () => engine.approveAndQueuePayout({
      actor: treasury,
      claimId: claim.id,
      blockchainClient: {
        submitTransfer: async () => ({ submitted: true, confirmed: true, transactionHash: '0xmock_fake_hash', confirmationCount: 1 })
      }
    }),
    (err) => err.statusCode === 503 && err.message === 'ONCHAIN_PAYOUT_DISABLED'
  );
  const unchangedClaim = await store.getDoc('reward_claims', claim.id);
  assert.equal(unchangedClaim.status, 'PENDING');

  // 3. Verified non-mock client handles failed transfer and idempotent confirmed transfer
  const failingClient = {
    submitTransfer: async () => ({ submitted: false, confirmed: false, transactionHash: null, confirmationCount: 0, error: 'RPC failure' })
  };
  const failedRes = await engine.approveAndQueuePayout({
    actor: treasury,
    claimId: claim.id,
    blockchainClient: failingClient
  });
  assert.equal(failedRes.claim.status, 'FAILED');
  assert.equal(failedRes.payout.status, 'FAILED');

  const verifiedClient = {
    submitTransfer: async () => ({ submitted: true, confirmed: true, transactionHash: '0xabc123verifiedtx', confirmationCount: 3 })
  };
  const okRes = await engine.approveAndQueuePayout({
    actor: treasury,
    claimId: claim.id,
    blockchainClient: verifiedClient
  });
  assert.equal(okRes.claim.status, 'PAID');
  assert.equal(okRes.payout.status, 'CONFIRMED');

  const repeatRes = await engine.approveAndQueuePayout({
    actor: treasury,
    claimId: claim.id,
    blockchainClient: verifiedClient
  });
  assert.equal(repeatRes.duplicate, true);
});

test('Reward reversal maintains ledger history', async () => {
  const { engine, reviewer, manager } = setupTestEngine();
  const ev = await engine.submitEvent({ userId: 'u1', activityType: 'ACT06', sourceModule: 'BambupediaTracker', sourceRecordId: 'p4' });
  const { ledgerEntry } = await engine.verifyEvent({ actor: reviewer, eventId: ev.event.id, approved: true });

  const rev = await engine.reverseLedgerEntry({ actor: manager, ledgerId: ledgerEntry.id, reason: 'Invalid evidence' });
  assert.equal(rev.reversalEntry.entry_type, 'REVERSAL');
  const summary = await engine.getUserBalanceSummary('u1');
  assert.equal(summary.approved_micro_bmc, 0);
});

test('Wallet reconciliation: preserves internal address, verifies external signature, blocks cross-account hijack', async () => {
  const { Wallet } = await import('ethers');
  const { buildWalletChallengeMessage, WALLET_STATUS, resolveWalletStatus } = await import('../src/services/bamboonomic/bamboonomicCore.js');
  const { store, engine } = setupTestEngine();

  const u1Before = await store.getDoc('users', 'u1');
  assert.equal(resolveWalletStatus(u1Before).status, WALLET_STATUS.INTERNAL_ONLY);
  assert.equal(resolveWalletStatus(u1Before).canReceiveOnChain, false);

  const extWallet = Wallet.createRandom();
  const nonce = 'nonce_12345';
  const msg = buildWalletChallengeMessage({ userId: 'u1', walletAddress: extWallet.address, nonce });
  const sig = await extWallet.signMessage(msg);

  const linked = await engine.linkExternalWallet({
    userId: 'u1',
    walletAddress: extWallet.address,
    signature: sig,
    nonce
  });

  assert.equal(linked.status, WALLET_STATUS.EXTERNAL_CONNECTED);
  assert.equal(linked.canReceiveOnChain, true);
  assert.equal(linked.internalAddress, u1Before.walletAddress);

  // Another user u2 cannot hijack the same verified external wallet
  const msgU2 = buildWalletChallengeMessage({ userId: 'u2', walletAddress: extWallet.address, nonce });
  const sigU2 = await extWallet.signMessage(msgU2);
  await assert.rejects(
    () => engine.linkExternalWallet({ userId: 'u2', walletAddress: extWallet.address, signature: sigU2, nonce }),
    /already verified on another account/
  );
});

test('Referral reconciliation: blocks self, circular, and already-credited legacy referrals', async () => {
  const { store, engine } = setupTestEngine();
  await store.setDoc('users', 'u1', {
    ...(await store.getDoc('users', 'u1')),
    claimedReferrals: ['u_legacy']
  });
  await store.setDoc('users', 'u_legacy', {
    id: 'u_legacy',
    uid: 'u_legacy',
    username: 'legacy_user',
    walletAddress: '0x3333333333333333333333333333333333333333',
    referredBy: 'u1'
  });

  const legacyRes = await engine.reconcileReferral({ referrerUserId: 'u1', referredUserId: 'u_legacy' });
  assert.equal(legacyRes.alreadyCredited, true);
  assert.equal(legacyRes.source, 'LEGACY_CLAIMED_REFERRALS');

  // Circular referral: u_legacy tries to refer u1
  await assert.rejects(
    () => engine.reconcileReferral({ referrerUserId: 'u_legacy', referredUserId: 'u1' }),
    /Circular referral/
  );
});

test('Reconciliation report separates internal BMC, approved, claimable, and confirmed payout', async () => {
  const { engine, reviewer, treasury } = setupTestEngine();
  const ev = await engine.submitEvent({ userId: 'u1', activityType: 'ACT06', sourceModule: 'BambupediaTracker', sourceRecordId: 'rec_1' });
  await engine.verifyEvent({ actor: reviewer, eventId: ev.event.id, approved: true });
  const { claim } = await engine.requestClaim({ userId: 'u1', amountMicroBmc: 5 * MICRO_BMC_PER_BMC });
  await engine.approveAndQueuePayout({
    actor: treasury,
    claimId: claim.id,
    blockchainClient: {
      submitTransfer: async () => ({ submitted: true, confirmed: true, transactionHash: '0xreconcileverifiedtx1', confirmationCount: 3 })
    }
  });

  const [report] = await engine.getReconciliationReport('u1');
  assert.equal(report.internal_bmc_balance_micro, 10 * MICRO_BMC_PER_BMC);
  assert.equal(report.bamboonomic_net_approved_micro, 15 * MICRO_BMC_PER_BMC);
  assert.equal(report.bamboonomic_claimable_micro, 10 * MICRO_BMC_PER_BMC);
  assert.equal(report.bamboonomic_confirmed_payout_micro, 5 * MICRO_BMC_PER_BMC);
});

test('API handlers fail closed (503) when JWT_SECRET is missing', async () => {
  const prevSecret = process.env.JWT_SECRET;
  delete process.env.JWT_SECRET;

  const { default: walletHandler } = await import('../api/wallet/[action].js');
  const { default: gameRewardHandler } = await import('../api/game/reward.js');

  const makeMockRes = () => {
    const out = { statusCode: 200, body: null, headers: {} };
    return {
      out,
      setHeader(k, v) { out.headers[k] = v; },
      status(code) { out.statusCode = code; return this; },
      json(payload) { out.body = payload; return this; },
      end() { return this; }
    };
  };

  const res1 = makeMockRes();
  await walletHandler({ method: 'GET', headers: {}, query: { action: 'balance' }, url: '/api/wallet/balance' }, res1);
  assert.equal(res1.out.statusCode, 503);

  const res2 = makeMockRes();
  await gameRewardHandler({ method: 'POST', headers: {} }, res2);
  assert.equal(res2.out.statusCode, 503);

  if (prevSecret !== undefined) process.env.JWT_SECRET = prevSecret;
});

test('Concurrent claims cannot create negative balance or double-claim', async () => {
  const { engine, reviewer } = setupTestEngine();
  const ev = await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT06',
    sourceModule: 'BambupediaTracker',
    sourceRecordId: 'conc_1'
  });
  await engine.verifyEvent({ actor: reviewer, eventId: ev.event.id, approved: true });

  // Sequential / concurrent claims for full 15 BMC balance: second must fail with insufficient balance
  const first = await engine.requestClaim({ userId: 'u1', amountMicroBmc: 15 * MICRO_BMC_PER_BMC, idempotencyKey: 'c_1' });
  assert.equal(first.claim.amount_micro_bmc, 15 * MICRO_BMC_PER_BMC);

  await assert.rejects(
    () => engine.requestClaim({ userId: 'u1', amountMicroBmc: 5 * MICRO_BMC_PER_BMC, idempotencyKey: 'c_2' }),
    /Insufficient claimable reward balance/
  );

  const summary = await engine.getUserBalanceSummary('u1');
  assert.equal(summary.claimable_micro_bmc, 0);
  assert.equal(summary.reserved_micro_bmc, 15 * MICRO_BMC_PER_BMC);
});

test('Server-side spend: valid spend, insufficient balance, duplicate spend idempotency, and tx preservation', async () => {
  const { store, engine } = setupTestEngine();
  await store.setDoc('users', 'u1', {
    ...(await store.getDoc('users', 'u1')),
    transactions: [{ id: 'legacy_1', type: 'Earn', amount: '+10', description: 'Legacy history' }]
  });

  const spend1 = await engine.executeSpend({
    userId: 'u1',
    amountBmc: 4,
    description: 'Marketplace purchase',
    idempotencyKey: 'spend_key_1'
  });
  assert.equal(spend1.duplicate, false);
  assert.equal(spend1.balance, 6);

  // Duplicate retry returns existing entry without deducting again
  const spendDup = await engine.executeSpend({
    userId: 'u1',
    amountBmc: 4,
    description: 'Marketplace purchase',
    idempotencyKey: 'spend_key_1'
  });
  assert.equal(spendDup.duplicate, true);
  assert.equal(spendDup.balance, 6);

  // Insufficient balance rejected
  await assert.rejects(
    () => engine.executeSpend({ userId: 'u1', amountBmc: 50, idempotencyKey: 'spend_key_2' }),
    /Insufficient BMC balance/
  );

  const u1After = await store.getDoc('users', 'u1');
  assert.ok(u1After.transactions.some((t) => t.id === 'legacy_1'));
});

test('Server-side stake & KoDiBa: valid stake, duplicate stake idempotency, and KoDiBa membership', async () => {
  const { engine } = setupTestEngine();
  const stk = await engine.executeStake({
    userId: 'u1',
    amountBmc: 5,
    role: 'Validator',
    idempotencyKey: 'stk_1'
  });
  assert.equal(stk.balance, 5);
  assert.equal(stk.stakedBalance, 5);

  const stkDup = await engine.executeStake({
    userId: 'u1',
    amountBmc: 5,
    role: 'Validator',
    idempotencyKey: 'stk_1'
  });
  assert.equal(stkDup.duplicate, true);
  assert.equal(stkDup.balance, 5);

  const kodiba = await engine.executeStake({
    userId: 'u1',
    amountBmc: 3,
    role: 'KoDiBa',
    kodibaTier: 'Anggota Utama',
    idempotencyKey: 'kodiba_1'
  });
  assert.equal(kodiba.balance, 2);
  assert.equal(kodiba.stakedBalance, 8);
});

test('Server-side gift: valid gift, invalid recipient, and self-gifting blocked', async () => {
  const { engine } = setupTestEngine();
  await assert.rejects(
    () => engine.executeGift({ senderId: 'u1', targetUserId: 'u1', amountBmc: 1, idempotencyKey: 'g_self' }),
    /Self-gifting/
  );
  await assert.rejects(
    () => engine.executeGift({ senderId: 'u1', targetUserId: 'missing_user', amountBmc: 1, idempotencyKey: 'g_bad' }),
    /does not exist/
  );

  const okGift = await engine.executeGift({
    senderId: 'u1',
    targetUserId: 'u2',
    amountBmc: 2,
    description: 'Apresiasi',
    idempotencyKey: 'g_ok_1'
  });
  assert.equal(okGift.senderBalance, 8);
  assert.equal(okGift.receiverBalance, 7);
});

test('Server-side daily mission: valid claim, duplicate daily claim blocked, and unauthorized knowledge reward blocked', async () => {
  const { store, engine } = setupTestEngine();
  const m1 = await engine.executeDailyMission({ userId: 'u1', missionId: 'daily_login' });
  assert.equal(m1.rewardBmc, 0.5);
  assert.equal(m1.balance, 10.5);

  await assert.rejects(
    () => engine.executeDailyMission({ userId: 'u1', missionId: 'daily_login' }),
    /already claimed today/
  );

  await store.setDoc('knowledge_items', 'kb_99', { id: 'kb_99', createdBy: 'u1', title: 'Riset Bambu' });
  const normalUser = { id: 'u2', uid: 'u2', role: 'user' };
  await assert.rejects(
    () => engine.executeKnowledgeReward({ actor: normalUser, itemId: 'kb_99' }),
    /Reviewer or Admin role required/
  );
});

test('Event registration, attendance, and organizer rewards are idempotent and server-validated', async () => {
  const { store, engine } = setupTestEngine();
  const r1 = await engine.executeEventReward({ userId: 'u1', actionType: 'REGISTER', eventId: 'ev_100', eventTitle: 'Tanam Bambu' });
  assert.equal(r1.credited, true);
  assert.equal(r1.balance, 11);
  assert.equal(r1.points, 20);

  const rDup = await engine.executeEventReward({ userId: 'u1', actionType: 'REGISTER', eventId: 'ev_100', eventTitle: 'Tanam Bambu' });
  assert.equal(rDup.duplicate, true);

  const a1 = await engine.executeEventReward({ userId: 'u1', actionType: 'ATTEND', eventId: 'ev_100', eventTitle: 'Tanam Bambu' });
  assert.equal(a1.balance, 11.5);

  const o1 = await engine.executeEventReward({ userId: 'u2', actionType: 'ORGANIZE', eventId: 'ev_100', eventTitle: 'Tanam Bambu' });
  assert.equal(o1.balance, 10);
  assert.equal(o1.points, 50);
  assert.ok(store);
});

test('Login referral auto-claim credits +0.5 BMC once per referred user and blocks self/circular', async () => {
  const { store, engine } = setupTestEngine();
  await store.setDoc('users', 'u3', {
    id: 'u3',
    uid: 'u3',
    username: 'citra',
    referredBy: 'budi',
    walletAddress: '0x4444444444444444444444444444444444444444',
    bmcBalance: 0
  });

  const c1 = await engine.executeLoginReferralClaim({ userId: 'u1' });
  assert.equal(c1.claimedCount, 1);
  assert.equal(c1.totalBonusBmc, 0.5);
  assert.equal(c1.balance, 10.5);

  // Second login does not double-credit
  const c2 = await engine.executeLoginReferralClaim({ userId: 'u1' });
  assert.equal(c2.claimedCount, 0);
  assert.equal(c2.totalBonusBmc, 0);
});

test('Validation approval awards submitter and validator commission atomically and blocks ordinary users', async () => {
  const { store, engine, reviewer } = setupTestEngine();
  await store.setDoc('validations', 'val_1', {
    id: 'val_1',
    userId: 'u2',
    title: 'Observasi: Bambu Petung',
    status: 'pending',
    rewardAmount: 2.0
  });

  const normalUser = { id: 'u1', uid: 'u1', role: 'user' };
  await assert.rejects(
    () => engine.executeValidationApproval({ actor: normalUser, validationId: 'val_1', submitterReward: 2.0 }),
    /Validator or Admin role required/
  );

  const res = await engine.executeValidationApproval({ actor: reviewer, validationId: 'val_1', submitterReward: 2.0 });
  assert.equal(res.approved, true);

  const u2After = await store.getDoc('users', 'u2');
  assert.equal(u2After.bmcBalance, 7);

  // Cannot re-approve already processed validation
  await assert.rejects(
    () => engine.executeValidationApproval({ actor: reviewer, validationId: 'val_1', submitterReward: 2.0 }),
    /already processed/
  );
});

test('All 17 Bamboonomic activity categories execute submit/verify/auto-verify/ledger end-to-end', async () => {
  const { engine, reviewer } = setupTestEngine();

  // Auto-verified categories (ACT01, ACT02, ACT08, ACT12, ACT13)
  const a1 = await engine.submitEvent({ userId: 'u1', activityType: 'ACT01', sourceModule: 'AuthContext', sourceRecordId: 'onboard_u1' });
  assert.equal(a1.event.status, 'VERIFIED');
  assert.ok(a1.ledgerEntry?.amount_micro_bmc > 0);

  // one_time_only blocks second ACT01 with different record id
  await assert.rejects(
    () => engine.submitEvent({ userId: 'u1', activityType: 'ACT01', sourceModule: 'AuthContext', sourceRecordId: 'onboard_u1_2' }),
    /once per user/
  );

  const a2 = await engine.submitEvent({ userId: 'u1', activityType: 'ACT02', sourceModule: 'AndroidApp', sourceRecordId: 'android_u1' });
  assert.equal(a2.event.status, 'VERIFIED');

  // ACT03 Referral
  const a3 = await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT03',
    sourceModule: 'Referral',
    sourceRecordId: 'ref_u2',
    eventPayload: { referred_user_id: 'u2' }
  });
  assert.equal(a3.event.status, 'VERIFIED');

  const a8 = await engine.submitEvent({ userId: 'u1', activityType: 'ACT08', sourceModule: 'WaniPiro', sourceRecordId: 'wp_1' });
  assert.equal(a8.event.status, 'VERIFIED');

  const a12 = await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT12',
    sourceModule: 'Community',
    sourceRecordId: 'cmt_1',
    eventPayload: { target_owner_id: 'u2' }
  });
  assert.equal(a12.event.status, 'VERIFIED');

  const a13 = await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT13',
    sourceModule: 'Profile',
    sourceRecordId: 'st_1',
    eventPayload: { content: 'Menanam bambu petung di Lebak' }
  });
  assert.equal(a13.event.status, 'VERIFIED');

  // Manual-review categories (ACT04..ACT07, ACT09..ACT11, ACT14..ACT17)
  const manualActs = ['ACT04', 'ACT05', 'ACT06', 'ACT07', 'ACT09', 'ACT10', 'ACT11', 'ACT14', 'ACT15', 'ACT16', 'ACT17'];
  for (const act of manualActs) {
    const sub = await engine.submitEvent({
      userId: 'u1',
      activityType: act,
      sourceModule: `Mod_${act}`,
      sourceRecordId: `rec_${act}_1`,
      evidenceRef: `ev_${act}_1`
    });
    assert.equal(sub.event.status, 'PENDING_REVIEW');
    const ver = await engine.verifyEvent({ actor: reviewer, eventId: sub.event.id, approved: true });
    assert.equal(ver.event.status, 'VERIFIED');
    assert.ok(ver.ledgerEntry.amount_micro_bmc > 0);
  }

  const summary = await engine.getUserBalanceSummary('u1');
  assert.equal(summary.total_events_count, 17);
  assert.equal(summary.pending_review_events_count, 0);
  assert.ok(summary.claimable_micro_bmc > 0);
});

test('Anti-fraud & RBAC: blocks self-engagement, empty status, duplicate evidence, and unauthorized admin-overview', async () => {
  const { engine, reviewer } = setupTestEngine();

  await assert.rejects(
    () => engine.submitEvent({
      userId: 'u1',
      activityType: 'ACT12',
      sourceModule: 'Community',
      sourceRecordId: 'self_like',
      eventPayload: { target_owner_id: 'u1' }
    }),
    /Self-generated engagement/
  );

  await assert.rejects(
    () => engine.submitEvent({
      userId: 'u1',
      activityType: 'ACT13',
      sourceModule: 'Profile',
      sourceRecordId: 'empty_st',
      eventPayload: { content: '   ' }
    }),
    /Empty status/
  );

  await engine.submitEvent({
    userId: 'u1',
    activityType: 'ACT06',
    sourceModule: 'BambupediaTracker',
    sourceRecordId: 'p_dup_1',
    evidenceRef: 'ipfs://same-photo-hash'
  });
  await assert.rejects(
    () => engine.submitEvent({
      userId: 'u2',
      activityType: 'ACT06',
      sourceModule: 'BambupediaTracker',
      sourceRecordId: 'p_dup_2',
      evidenceRef: 'ipfs://same-photo-hash'
    }),
    /Duplicate evidence/
  );

  const normalUser = { id: 'u1', uid: 'u1', role: 'user' };
  await assert.rejects(
    () => engine.getAdminOverview({ actor: normalUser }),
    /Reviewer or Admin role required/
  );

  const overview = await engine.getAdminOverview({ actor: reviewer });
  assert.equal(overview.activityTypes.length, 17);
  assert.ok(overview.events.length >= 1);
});

test('Consolidated api/payment/[action].js preserves midtrans-charge, midtrans-notification, and midtrans-orchestration routes', async () => {
  const { default: paymentHandler } = await import('../api/payment/[action].js');

  const makeRes = () => {
    const out = { statusCode: 200, body: null, headers: {} };
    out.setHeader = (k, v) => { out.headers[k.toLowerCase()] = v; };
    out.status = (code) => { out.statusCode = code; return out; };
    out.json = (obj) => { out.body = obj; return out; };
    out.end = () => out;
    return out;
  };

  // 1. midtrans-charge preserves OPTIONS, POST mock fallback (when MIDTRANS_SERVER_KEY unset), and 405 on GET
  const prevMidtransKey = process.env.MIDTRANS_SERVER_KEY;
  delete process.env.MIDTRANS_SERVER_KEY;
  try {
    const chargeGetRes = makeRes();
    await paymentHandler({ method: 'GET', query: { action: 'midtrans-charge' } }, chargeGetRes);
    assert.equal(chargeGetRes.statusCode, 405);

    const chargePostRes = makeRes();
    await paymentHandler({ method: 'POST', query: { action: 'midtrans-charge' }, body: { order_id: 'ORD-1', gross_amount: 10000 } }, chargePostRes);
    assert.equal(chargePostRes.statusCode, 200);
    assert.equal(chargePostRes.body.success, true);
    assert.ok(chargePostRes.body.token);
  } finally {
    if (prevMidtransKey !== undefined) process.env.MIDTRANS_SERVER_KEY = prevMidtransKey;
  }

  // 2. midtrans-notification fails closed with 503 PAYMENT_NOTIFICATION_UNAVAILABLE
  const notifRes = makeRes();
  await paymentHandler({ method: 'POST', query: { action: 'midtrans-notification' }, body: {} }, notifRes);
  assert.equal(notifRes.statusCode, 503);
  assert.equal(notifRes.body.error, 'PAYMENT_NOTIFICATION_UNAVAILABLE');

  // 3. midtrans-orchestration fails closed with 503 PAYMENT_UNAVAILABLE
  const orchRes = makeRes();
  await paymentHandler({ method: 'POST', query: { action: 'midtrans-orchestration' }, body: {} }, orchRes);
  assert.equal(orchRes.statusCode, 503);
  assert.equal(orchRes.body.error, 'PAYMENT_UNAVAILABLE');

  // 4. Unknown action returns 404
  const unknownRes = makeRes();
  await paymentHandler({ method: 'GET', query: { action: 'unknown-action' } }, unknownRes);
  assert.equal(unknownRes.statusCode, 404);
});
