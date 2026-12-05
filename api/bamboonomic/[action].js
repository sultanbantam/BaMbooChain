import admin from 'firebase-admin';
import { getFirebaseAdmin } from '../_utils/firebaseAdmin.js';
import { FirestoreBamboonomicStore, createBamboonomicEngine } from './_engine.js';
import { hasBamboonomicRole } from '../../src/services/bamboonomic/bamboonomicCore.js';
import { applyRestrictedCorsHeaders, executeServerOpenAiChat } from '../_utils/aiProxy.js';

const resolveAuthenticatedActor = async (req, db) => {
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const idToken = authHeader.split(' ')[1];
  const app = getFirebaseAdmin();
  if (!app || app.error) return null;

  const decoded = await admin.auth().verifyIdToken(idToken);
  const userSnap = await db.collection('users').doc(decoded.uid).get();
  const userData = userSnap.exists ? userSnap.data() : {};
  return {
    uid: decoded.uid,
    id: decoded.uid,
    email: decoded.email || userData.email || '',
    ...userData
  };
};

export default async function handler(req, res) {
  const corsResult = applyRestrictedCorsHeaders(req, res);
  if (!corsResult.allowed) {
    return res.status(403).json({ success: false, error: 'Origin not allowed by CORS policy.', code: 'CORS_ORIGIN_DENIED' });
  }

  if (req.method === 'OPTIONS') return res.status(200).end();

  const app = getFirebaseAdmin();
  if (!app || app.error) {
    return res.status(503).json({ error: 'Firebase Admin not configured on server.' });
  }

  const rawActionPre = String(req.query.action || '').replace(/^\/+|\/+$/g, '');
  if (req.method === 'GET' && rawActionPre === 'runtime-health') {
    if (process.env.VERCEL_ENV === 'production') {
      return res.status(404).json({ error: 'Not found' });
    }
    let saProjectId = null;
    let saValid = false;
    try {
      const parsed = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || '{}');
      saProjectId = parsed.project_id || null;
      saValid = Boolean(saProjectId && parsed.client_email && parsed.private_key);
    } catch {
      saValid = false;
    }
    let adminAuthConnected = false;
    let adminFirestoreConnected = false;
    try {
      await admin.auth().listUsers(1);
      adminAuthConnected = true;
    } catch {
      adminAuthConnected = false;
    }
    try {
      await admin.firestore().collection('reward_programs').limit(1).get();
      adminFirestoreConnected = true;
    } catch {
      adminFirestoreConnected = false;
    }
    return res.status(200).json({
      success: true,
      vercelEnv: process.env.VERCEL_ENV || null,
      firebaseProjectId: process.env.FIREBASE_PROJECT_ID || null,
      serviceAccountValid: saValid,
      serviceAccountProjectId: saProjectId,
      jwtSecretConfigured: Boolean(process.env.JWT_SECRET),
      jwtSecretLengthOk: String(process.env.JWT_SECRET || '').length >= 64,
      adminAuthConnected,
      adminFirestoreConnected
    });
  }

  const db = admin.firestore();
  let actor;
  try {
    actor = await resolveAuthenticatedActor(req, db);
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }

  if (!actor) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const store = new FirestoreBamboonomicStore(db);
  const engine = createBamboonomicEngine(store);
  const rawAction = String(req.query.action || '').replace(/^\/+|\/+$/g, '');

  try {
    if (req.method === 'POST' && rawAction === 'ai-chat') {
      const { feature, messages, options } = req.body || {};
      const result = await executeServerOpenAiChat({
        actor,
        feature,
        messages,
        options,
        usageLogger: (entry) => db.collection('ai_usage_logs').add(entry)
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'GET' && rawAction === 'summary') {
      const summary = await engine.getUserBalanceSummary(actor.uid);
      return res.status(200).json({ success: true, summary });
    }

    if (req.method === 'GET' && rawAction === 'activities') {
      await engine.ensureInitialized();
      const [activityTypes, events] = await Promise.all([
        store.listDocs('reward_activity_types'),
        store.listDocs('reward_events', (e) => e.user_id === actor.uid)
      ]);
      return res.status(200).json({ success: true, activityTypes, events });
    }

    if (req.method === 'GET' && rawAction === 'ledger') {
      const ledger = await store.listDocs('reward_ledger', (l) => l.user_id === actor.uid);
      return res.status(200).json({ success: true, ledger });
    }

    if (req.method === 'GET' && rawAction === 'claims') {
      const [claims, payouts] = await Promise.all([
        store.listDocs('reward_claims', (c) => c.user_id === actor.uid),
        store.listDocs('reward_payouts', (p) => p.user_id === actor.uid)
      ]);
      return res.status(200).json({ success: true, claims, payouts });
    }

    if (req.method === 'POST' && rawAction === 'events') {
      const { activityType, sourceModule, sourceRecordId, eventPayload, evidenceRef } = req.body || {};
      const result = await engine.submitEvent({
        userId: actor.uid,
        activityType,
        sourceModule,
        sourceRecordId,
        eventPayload,
        evidenceRef
      });
      return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'claim') {
      const { amountMicroBmc, idempotencyKey } = req.body || {};
      const result = await engine.requestClaim({
        userId: actor.uid,
        amountMicroBmc,
        idempotencyKey
      });
      return res.status(result.duplicate ? 200 : 201).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'staging-bootstrap-admin') {
      if (
        process.env.VERCEL_ENV !== 'preview' ||
        process.env.FIREBASE_PROJECT_ID !== 'bamboochain-staging' ||
        !String(actor.email || '').endsWith('@test.bamboochain.id')
      ) {
        return res.status(404).json({ error: 'Not found' });
      }
      await admin.auth().setCustomUserClaims(actor.uid, { admin: true, role: 'admin_yayasan' });
      await db.collection('users').doc(actor.uid).set(
        { isAdmin: true, role: 'admin_yayasan', bamboonomicRole: 'ADMIN' },
        { merge: true }
      );
      return res.status(200).json({ success: true, uid: actor.uid, customClaimsSet: true });
    }

    if (req.method === 'GET' && rawAction === 'admin-overview') {
      const overview = await engine.getAdminOverview({ actor });
      return res.status(200).json({ success: true, ...overview });
    }

    if (req.method === 'POST' && rawAction === 'admin-verify') {
      const { eventId, approved, qualityScore, verificationScore, impactMultiplier, reason } = req.body || {};
      const result = await engine.verifyEvent({
        actor,
        eventId,
        approved,
        qualityScore,
        verificationScore,
        impactMultiplier,
        reason
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'admin-approve') {
      if (!hasBamboonomicRole(actor, 'TREASURY')) {
        return res.status(403).json({
          success: false,
          error: 'Forbidden: Treasury or Admin role required for payout execution',
          code: 'FORBIDDEN'
        });
      }
      return res.status(503).json({
        success: false,
        error: 'ONCHAIN_PAYOUT_DISABLED',
        code: 'ONCHAIN_PAYOUT_DISABLED',
        message: 'ONCHAIN_PAYOUT_DISABLED: Verified Stage 2 Treasury Signer is not active.'
      });
    }

    if (req.method === 'POST' && rawAction === 'admin-allocations') {
      const { activityType, weightBps, allocatedMicroBmc, reason } = req.body || {};
      const result = await engine.updateAllocation({
        actor,
        activityType,
        weightBps,
        allocatedMicroBmc,
        reason
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'admin-reverse') {
      const { ledgerId, reason } = req.body || {};
      const result = await engine.reverseLedgerEntry({ actor, ledgerId, reason });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'link-wallet') {
      const { walletAddress, signature, nonce } = req.body || {};
      const walletStatus = await engine.linkExternalWallet({
        userId: actor.uid,
        walletAddress,
        signature,
        nonce
      });
      return res.status(200).json({ success: true, walletStatus });
    }

    if (req.method === 'POST' && rawAction === 'reconcile-referral') {
      const { referredUserId } = req.body || {};
      const result = await engine.reconcileReferral({
        referrerUserId: actor.uid,
        referredUserId
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'GET' && rawAction === 'reconciliation') {
      const report = await engine.getReconciliationReport(actor.uid);
      return res.status(200).json({ success: true, report: report[0] || null });
    }

    if (req.method === 'POST' && rawAction === 'balance-spend') {
      const { amountBmc, description, category, idempotencyKey } = req.body || {};
      const result = await engine.executeSpend({
        userId: actor.uid,
        amountBmc,
        description,
        category,
        idempotencyKey
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-stake') {
      const { amountBmc, role, kodibaTier, idempotencyKey } = req.body || {};
      const result = await engine.executeStake({
        userId: actor.uid,
        amountBmc,
        role,
        kodibaTier,
        idempotencyKey
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-gift') {
      const { targetUserId, amountBmc, description, idempotencyKey } = req.body || {};
      const result = await engine.executeGift({
        senderId: actor.uid,
        targetUserId,
        amountBmc,
        description,
        idempotencyKey
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-mission') {
      const { missionId, rewardBmc, idempotencyKey } = req.body || {};
      const result = await engine.executeDailyMission({
        userId: actor.uid,
        missionId,
        requestedRewardBmc: rewardBmc,
        idempotencyKey
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-knowledge-reward') {
      const { itemId } = req.body || {};
      const result = await engine.executeKnowledgeReward({ actor, itemId });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-event-reward') {
      const { actionType, eventId, eventTitle } = req.body || {};
      const result = await engine.executeEventReward({ userId: actor.uid, actionType, eventId, eventTitle });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-referral-claim') {
      const result = await engine.executeLoginReferralClaim({ userId: actor.uid });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-validation-approve') {
      const { validationId, submitterReward, plantingId, submitterId } = req.body || {};
      const result = await engine.executeValidationApproval({
        actor,
        validationId,
        submitterReward,
        plantingId,
        submitterId
      });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'POST' && rawAction === 'balance-checkin') {
      const result = await engine.executeDailyCheckin({ userId: actor.uid });
      return res.status(200).json({ success: true, ...result });
    }

    return res.status(404).json({ error: `Unknown bamboonomic action: ${rawAction}` });
  } catch (err) {
    const code = err.statusCode || 500;
    if (err.retryAfterSec) {
      res.setHeader('Retry-After', String(err.retryAfterSec));
    }
    return res.status(code).json({ success: false, error: err.message, code: err.code || 'INTERNAL_ERROR' });
  }
}
