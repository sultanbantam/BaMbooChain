import test from 'node:test';
import assert from 'node:assert/strict';
import admin from 'firebase-admin';
import { initializeApp as initClientApp, deleteApp as deleteClientApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';
import { FirestoreBamboonomicStore, createBamboonomicEngine } from '../api/bamboonomic/_engine.js';
import { MICRO_BMC_PER_BMC } from '../src/services/bamboonomic/bamboonomicCore.js';

const PROJECT_ID = 'demo-bamboonomic-staging';

// Ensure tests NEVER target production
assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'FIRESTORE_EMULATOR_HOST must be set');
assert.ok(process.env.FIREBASE_AUTH_EMULATOR_HOST, 'FIREBASE_AUTH_EMULATOR_HOST must be set');

if (!admin.apps.length) {
  admin.initializeApp({ projectId: PROJECT_ID });
}
const adminDb = admin.firestore();

const createClientForUser = async (email, password) => {
  const appName = `client_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const clientApp = initClientApp({ projectId: PROJECT_ID, apiKey: 'demo-fake-api-key' }, appName);
  const auth = getAuth(clientApp);
  const db = getFirestore(clientApp);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1] || 8080));

  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, email, password);
  } catch {
    cred = await signInWithEmailAndPassword(auth, email, password);
  }
  return { clientApp, auth, db, uid: cred.user.uid };
};

test('Firestore Emulator: Auth, Rules enforcement, and Server-Side Bamboonomic Transactions', async () => {
  const c1 = await createClientForUser('user1@demo.test', 'Password123!');
  const c2 = await createClientForUser('user2@demo.test', 'Password123!');
  const revClient = await createClientForUser('reviewer@demo.test', 'Password123!');

  try {
    // 1. Rules reject creating user with non-zero bmcBalance
    await assert.rejects(
      () => setDoc(doc(c1.db, 'users', c1.uid), { bmcBalance: 1000, stakedBalance: 0, isAdmin: false }),
      /PERMISSION_DENIED|permission-denied/i
    );

    // 2. Rules allow creating valid zero-balance user profile
    await setDoc(doc(c1.db, 'users', c1.uid), {
      id: c1.uid,
      username: 'user1_demo',
      walletAddress: '0x1111111111111111111111111111111111111111',
      bmcBalance: 0,
      stakedBalance: 0,
      isAdmin: false,
      kycStatus: 'unsubmitted'
    });
    await setDoc(doc(c2.db, 'users', c2.uid), {
      id: c2.uid,
      username: 'user2_demo',
      referredBy: 'user1_demo',
      walletAddress: '0x2222222222222222222222222222222222222222',
      bmcBalance: 0,
      stakedBalance: 0,
      isAdmin: false
    });

    // 3. Rules allow normal bio update & KYC pending submission, but block verified KYC, bmcBalance, and reward_ledger writes
    await updateDoc(doc(c1.db, 'users', c1.uid), { bioText: 'Petani Bambu', kycStatus: 'pending' });
    await assert.rejects(() => updateDoc(doc(c1.db, 'users', c1.uid), { bmcBalance: 999 }), /PERMISSION_DENIED|permission-denied/i);
    await assert.rejects(() => updateDoc(doc(c1.db, 'users', c1.uid), { kycStatus: 'verified' }), /PERMISSION_DENIED|permission-denied/i);
    await assert.rejects(() => updateDoc(doc(c1.db, 'users', c1.uid), { isAdmin: true }), /PERMISSION_DENIED|permission-denied/i);
    await assert.rejects(() => setDoc(doc(c1.db, 'reward_ledger', 'hack_1'), { user_id: c1.uid, amount_micro_bmc: 999999 }), /PERMISSION_DENIED|permission-denied/i);

    // 4. Legitimate existing app operation (plantings) works
    await setDoc(doc(c1.db, 'plantings', 'plt_emu_1'), { userId: c1.uid, species: 'Bambu Petung', amount: 10 });

    // 5. Server-side FirestoreBamboonomicStore transactions on Emulator
    const store = new FirestoreBamboonomicStore(adminDb);
    const engine = createBamboonomicEngine(store);

    // Event registration (+1.0), attendance (+0.5), organizer (+5.0)
    await engine.executeEventReward({ userId: c1.uid, actionType: 'REGISTER', eventId: 'ev_emu', eventTitle: 'Workshop' });
    await engine.executeEventReward({ userId: c1.uid, actionType: 'ATTEND', eventId: 'ev_emu', eventTitle: 'Workshop' });
    await engine.executeEventReward({ userId: c1.uid, actionType: 'ORGANIZE', eventId: 'ev_emu', eventTitle: 'Workshop' });

    // Referral claim (+0.5) & deduplication
    const ref1 = await engine.executeLoginReferralClaim({ userId: c1.uid });
    assert.equal(ref1.claimedCount, 1);
    assert.equal(ref1.totalBonusBmc, 0.5);
    const ref2 = await engine.executeLoginReferralClaim({ userId: c1.uid });
    assert.equal(ref2.claimedCount, 0);

    // Daily check-in (+0.001) & daily mission (+0.5)
    await engine.executeDailyCheckin({ userId: c1.uid });
    await engine.executeDailyMission({ userId: c1.uid, missionId: 'daily_login' });

    // Spend, Stake, KoDiBa, Gift
    await engine.executeSpend({ userId: c1.uid, amountBmc: 1, description: 'Test spend', idempotencyKey: 'emu_spn_1' });
    await engine.executeStake({ userId: c1.uid, amountBmc: 2, role: 'KoDiBa', kodibaTier: 'Anggota', idempotencyKey: 'emu_stk_1' });
    await engine.executeGift({ senderId: c1.uid, targetUserId: c2.uid, amountBmc: 1, description: 'Gift', idempotencyKey: 'emu_gft_1' });

    // Validation approval
    await adminDb.collection('validations').doc('val_emu_1').set({
      id: 'val_emu_1',
      userId: c2.uid,
      title: 'Observasi Bambu',
      status: 'pending',
      rewardAmount: 2.0
    });
    const reviewerActor = { id: revClient.uid, uid: revClient.uid, username: 'rev', bamboonomicRole: 'REVIEWER', isValidator: true, stakedBalance: 20 };
    await engine.executeValidationApproval({ actor: reviewerActor, validationId: 'val_emu_1', submitterReward: 2.0 });

    const u2Snap = await getDoc(doc(c2.db, 'users', c2.uid));
    assert.equal(u2Snap.data().bmcBalance, 3); // +1 gift +2 validation

    // Concurrent claim test in real Firestore transaction
    const ev = await engine.submitEvent({ userId: c1.uid, activityType: 'ACT06', sourceModule: 'BambupediaTracker', sourceRecordId: 'emu_p1' });
    await engine.verifyEvent({ actor: reviewerActor, eventId: ev.event.id, approved: true });

    const results = await Promise.allSettled([
      engine.requestClaim({ userId: c1.uid, amountMicroBmc: 15 * MICRO_BMC_PER_BMC, idempotencyKey: 'emu_clm_1' }),
      engine.requestClaim({ userId: c1.uid, amountMicroBmc: 15 * MICRO_BMC_PER_BMC, idempotencyKey: 'emu_clm_2' })
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
  } finally {
    await Promise.all([deleteClientApp(c1.clientApp), deleteClientApp(c2.clientApp), deleteClientApp(revClient.clientApp)]);
  }
});
