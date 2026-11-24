/**
 * BAMBOONOMIC CORE ENGINE (Pure Deterministic Logic)
 * - Integer micro-BMC accounting (1 BMC = 1,000,000 micro-BMC)
 * - 17 Ecosystem Activity Categories (Total initial weight = 100% / 10,000 bps)
 * - Scoring, caps, budget enforcement, anti-fraud, and RBAC helpers
 */

export const MICRO_BMC_PER_BMC = 1_000_000;

export const WALLET_STATUS = {
  INTERNAL_ONLY: 'INTERNAL_ONLY',
  EXTERNAL_CONNECTED: 'EXTERNAL_CONNECTED',
  CUSTODIAL_VERIFIED: 'CUSTODIAL_VERIFIED'
};

export const resolveWalletStatus = (userDoc) => {
  if (!userDoc) {
    return { status: WALLET_STATUS.INTERNAL_ONLY, address: '', canReceiveOnChain: false };
  }
  if (userDoc.verifiedExternalWallet && userDoc.externalWalletVerifiedBySignature === true) {
    return {
      status: WALLET_STATUS.EXTERNAL_CONNECTED,
      address: userDoc.verifiedExternalWallet,
      internalAddress: userDoc.walletAddress || '',
      canReceiveOnChain: true
    };
  }
  if (userDoc.custodialVerified === true && userDoc.walletAddress) {
    return {
      status: WALLET_STATUS.CUSTODIAL_VERIFIED,
      address: userDoc.walletAddress,
      internalAddress: userDoc.walletAddress,
      canReceiveOnChain: true
    };
  }
  return {
    status: WALLET_STATUS.INTERNAL_ONLY,
    address: userDoc.walletAddress || '',
    internalAddress: userDoc.walletAddress || '',
    canReceiveOnChain: false
  };
};

export const buildWalletChallengeMessage = ({ userId, walletAddress, nonce }) => {
  return `BaMbooChain Bamboonomic Wallet Verification\nUID: ${userId}\nWallet: ${walletAddress}\nNonce: ${nonce}`;
};

export const BMC_CONTRACT_CONFIG = {
  address: '0x812d9709f0A53982606b823Ee61d5CA216F7F9c0',
  chainId: 56,
  chainHex: '0x38',
  network: 'BSC',
  symbol: 'BMC',
  decimals: 18,
  explorerTxUrl: 'https://bscscan.com/tx/'
};

export const toMicroBmc = (bmcAmount) => {
  const num = Number(bmcAmount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.round(num * MICRO_BMC_PER_BMC);
};

export const fromMicroBmc = (microAmount) => {
  const intVal = Math.trunc(Number(microAmount) || 0);
  return Number((intVal / MICRO_BMC_PER_BMC).toFixed(6));
};

export const formatMicroBmc = (microAmount) => {
  return fromMicroBmc(microAmount).toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4
  });
};

export const INITIAL_PROGRAM_CONFIG = {
  id: 'prog_default_v1',
  name: 'Bamboonomic Ecosystem Reward Program v1',
  total_budget_micro_bmc: 1_000_000 * MICRO_BMC_PER_BMC, // 1,000,000 BMC initial period pool
  spent_budget_micro_bmc: 0,
  min_claim_micro_bmc: 1 * MICRO_BMC_PER_BMC, // 1 BMC minimum claim
  expiration_days: 365,
  status: 'ACTIVE'
};

export const INITIAL_ACTIVITY_TYPES = [
  { id: 'ACT01', name: 'Account registration and wallet onboarding', weight_bps: 200, source_module: 'AuthContext', route: '/login', requires_manual_review: false, one_time_only: true, daily_cap_micro_bmc: 5_000_000, weekly_cap_micro_bmc: 5_000_000, monthly_cap_micro_bmc: 5_000_000, max_per_user_micro_bmc: 5_000_000, base_reward_micro_bmc: 2_000_000, active: true },
  { id: 'ACT02', name: 'Android ecosystem activation', weight_bps: 200, source_module: 'AndroidApp', route: '/profile', requires_manual_review: false, one_time_only: true, daily_cap_micro_bmc: 5_000_000, weekly_cap_micro_bmc: 5_000_000, monthly_cap_micro_bmc: 5_000_000, max_per_user_micro_bmc: 5_000_000, base_reward_micro_bmc: 2_000_000, active: true },
  { id: 'ACT03', name: 'Referral', weight_bps: 800, source_module: 'Referral', route: '/profile', requires_manual_review: false, one_time_only: false, daily_cap_micro_bmc: 10_000_000, weekly_cap_micro_bmc: 40_000_000, monthly_cap_micro_bmc: 100_000_000, max_per_user_micro_bmc: 500_000_000, base_reward_micro_bmc: 500_000, active: true },
  { id: 'ACT04', name: 'KoDiBa membership', weight_bps: 500, source_module: 'KoDiBa', route: '/kodiba', requires_manual_review: true, one_time_only: true, daily_cap_micro_bmc: 10_000_000, weekly_cap_micro_bmc: 10_000_000, monthly_cap_micro_bmc: 10_000_000, max_per_user_micro_bmc: 10_000_000, base_reward_micro_bmc: 5_000_000, active: true },
  { id: 'ACT05', name: 'Bamboo database contribution', weight_bps: 600, source_module: 'BambupediaKnowledge', route: '/bambupedia/knowledge', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 50_000_000, weekly_cap_micro_bmc: 150_000_000, monthly_cap_micro_bmc: 400_000_000, max_per_user_micro_bmc: 2_000_000_000, base_reward_micro_bmc: 10_000_000, active: true },
  { id: 'ACT06', name: 'Bamboo planting, maintenance and harvesting', weight_bps: 1500, source_module: 'BambupediaTracker', route: '/bambupedia/tracker', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 100_000_000, weekly_cap_micro_bmc: 300_000_000, monthly_cap_micro_bmc: 800_000_000, max_per_user_micro_bmc: 5_000_000_000, base_reward_micro_bmc: 15_000_000, active: true },
  { id: 'ACT07', name: 'Articles, learning materials and Bamboo Academy', weight_bps: 800, source_module: 'Academy', route: '/bamboochain/academy', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 40_000_000, weekly_cap_micro_bmc: 120_000_000, monthly_cap_micro_bmc: 300_000_000, max_per_user_micro_bmc: 1_500_000_000, base_reward_micro_bmc: 10_000_000, active: true },
  { id: 'ACT08', name: 'WaniPiro bamboo product valuation', weight_bps: 300, source_module: 'WaniPiro', route: '/wanipiro', requires_manual_review: false, one_time_only: false, daily_cap_micro_bmc: 3_000_000, weekly_cap_micro_bmc: 12_000_000, monthly_cap_micro_bmc: 30_000_000, max_per_user_micro_bmc: 200_000_000, base_reward_micro_bmc: 500_000, active: true },
  { id: 'ACT09', name: 'bambuNUSA marketplace', weight_bps: 1000, source_module: 'Marketplace', route: '/marketplace', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 50_000_000, weekly_cap_micro_bmc: 200_000_000, monthly_cap_micro_bmc: 500_000_000, max_per_user_micro_bmc: 3_000_000_000, base_reward_micro_bmc: 5_000_000, active: true },
  { id: 'ACT10', name: 'Partnership and collaboration', weight_bps: 1200, source_module: 'Partners', route: '/partners', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 100_000_000, weekly_cap_micro_bmc: 300_000_000, monthly_cap_micro_bmc: 600_000_000, max_per_user_micro_bmc: 3_000_000_000, base_reward_micro_bmc: 25_000_000, active: true },
  { id: 'ACT11', name: 'Job vacancy and product requirement listings', weight_bps: 300, source_module: 'Careers', route: '/careers', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 10_000_000, weekly_cap_micro_bmc: 30_000_000, monthly_cap_micro_bmc: 80_000_000, max_per_user_micro_bmc: 400_000_000, base_reward_micro_bmc: 3_000_000, active: true },
  { id: 'ACT12', name: 'Subscribe, like, comments, gifts and emojis', weight_bps: 400, source_module: 'Community', route: '/community', requires_manual_review: false, one_time_only: false, daily_cap_micro_bmc: 1_000_000, weekly_cap_micro_bmc: 5_000_000, monthly_cap_micro_bmc: 15_000_000, max_per_user_micro_bmc: 100_000_000, base_reward_micro_bmc: 100_000, active: true },
  { id: 'ACT13', name: 'User status and platform interactions', weight_bps: 300, source_module: 'Profile', route: '/profile', requires_manual_review: false, one_time_only: false, daily_cap_micro_bmc: 1_000_000, weekly_cap_micro_bmc: 4_000_000, monthly_cap_micro_bmc: 12_000_000, max_per_user_micro_bmc: 80_000_000, base_reward_micro_bmc: 100_000, active: true },
  { id: 'ACT14', name: 'Bamboo plantation potential land data', weight_bps: 700, source_module: 'Plantation', route: '/plantation', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 50_000_000, weekly_cap_micro_bmc: 150_000_000, monthly_cap_micro_bmc: 400_000_000, max_per_user_micro_bmc: 2_000_000_000, base_reward_micro_bmc: 20_000_000, active: true },
  { id: 'ACT15', name: 'Events creation and participation', weight_bps: 500, source_module: 'Events', route: '/events', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 20_000_000, weekly_cap_micro_bmc: 60_000_000, monthly_cap_micro_bmc: 150_000_000, max_per_user_micro_bmc: 800_000_000, base_reward_micro_bmc: 5_000_000, active: true },
  { id: 'ACT16', name: 'Volunteer activities', weight_bps: 400, source_module: 'Volunteers', route: '/volunteers', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 20_000_000, weekly_cap_micro_bmc: 60_000_000, monthly_cap_micro_bmc: 150_000_000, max_per_user_micro_bmc: 800_000_000, base_reward_micro_bmc: 5_000_000, active: true },
  { id: 'ACT17', name: 'Bamboo architectural designs', weight_bps: 300, source_module: 'Build', route: '/build', requires_manual_review: true, one_time_only: false, daily_cap_micro_bmc: 30_000_000, weekly_cap_micro_bmc: 90_000_000, monthly_cap_micro_bmc: 250_000_000, max_per_user_micro_bmc: 1_500_000_000, base_reward_micro_bmc: 15_000_000, active: true }
];

export const buildIdempotencyKey = ({ activityType, sourceModule, sourceRecordId, userId }) => {
  return [
    String(activityType || '').trim().toUpperCase(),
    String(sourceModule || '').trim(),
    String(sourceRecordId || '').trim(),
    String(userId || '').trim()
  ].join(':');
};

export const computeRewardScoreAndMicroBmc = ({
  activityConfig,
  qualityScore = 1.0,
  verificationScore = 1.0,
  impactMultiplier = 1.0,
  remainingBudgetMicroBmc = 0,
  userDailyMicroBmc = 0,
  userWeeklyMicroBmc = 0,
  userMonthlyMicroBmc = 0,
  userTotalMicroBmc = 0
}) => {
  if (!activityConfig || !activityConfig.active) {
    return { rewardScore: 0, amountMicroBmc: 0, cappedReason: 'INACTIVE_ACTIVITY' };
  }

  const baseWeight = Number(activityConfig.weight_bps || 0) / 10000;
  const q = Math.max(0, Math.min(2, Number(qualityScore) || 0));
  const v = Math.max(0, Math.min(2, Number(verificationScore) || 0));
  const m = Math.max(0, Math.min(3, Number(impactMultiplier) || 0));

  const rewardScore = Number((baseWeight * q * v * m).toFixed(6));
  const baseMicro = Math.trunc(Number(activityConfig.base_reward_micro_bmc || 0));

  // Integer scaling using basis points of multiplier (q * v * m * 10000)
  const factorBps = Math.round(q * v * m * 10000);
  let candidateMicroBmc = Math.floor((baseMicro * factorBps) / 10000);

  // Enforce caps & remaining budget strictly
  const dailyHeadroom = Math.max(0, (activityConfig.daily_cap_micro_bmc ?? Infinity) - userDailyMicroBmc);
  const weeklyHeadroom = Math.max(0, (activityConfig.weekly_cap_micro_bmc ?? Infinity) - userWeeklyMicroBmc);
  const monthlyHeadroom = Math.max(0, (activityConfig.monthly_cap_micro_bmc ?? Infinity) - userMonthlyMicroBmc);
  const userTotalHeadroom = Math.max(0, (activityConfig.max_per_user_micro_bmc ?? Infinity) - userTotalMicroBmc);
  const budgetHeadroom = Math.max(0, Math.trunc(Number(remainingBudgetMicroBmc) || 0));

  const allowedMicroBmc = Math.min(
    candidateMicroBmc,
    dailyHeadroom,
    weeklyHeadroom,
    monthlyHeadroom,
    userTotalHeadroom,
    budgetHeadroom
  );

  let cappedReason = null;
  if (allowedMicroBmc < candidateMicroBmc) {
    if (budgetHeadroom <= allowedMicroBmc) cappedReason = 'BUDGET_EXHAUSTED';
    else if (dailyHeadroom <= allowedMicroBmc) cappedReason = 'DAILY_CAP_REACHED';
    else if (weeklyHeadroom <= allowedMicroBmc) cappedReason = 'WEEKLY_CAP_REACHED';
    else if (monthlyHeadroom <= allowedMicroBmc) cappedReason = 'MONTHLY_CAP_REACHED';
    else cappedReason = 'USER_MAX_CAP_REACHED';
  }

  return {
    rewardScore,
    amountMicroBmc: Math.max(0, Math.trunc(allowedMicroBmc)),
    cappedReason
  };
};

export const validateAntiFraud = ({ event, activityConfig, existingUserEvents = [], allEvents = [] }) => {
  const idempotencyKey = event.idempotency_key || buildIdempotencyKey({
    activityType: event.activity_type,
    sourceModule: event.source_module,
    sourceRecordId: event.source_record_id,
    userId: event.user_id
  });

  if (allEvents.some((e) => e.idempotency_key === idempotencyKey)) {
    return { ok: false, code: 'DUPLICATE_EVENT', message: 'Event already recorded for this idempotency key.' };
  }

  if (activityConfig?.one_time_only) {
    const alreadyEarned = existingUserEvents.some(
      (e) => e.activity_type === event.activity_type && e.status !== 'REJECTED'
    );
    if (alreadyEarned) {
      return { ok: false, code: 'ONE_TIME_LIMIT', message: `Activity ${event.activity_type} can only be claimed once per user.` };
    }
  }

  if (event.activity_type === 'ACT03') {
    const referredUserId = event.event_payload?.referred_user_id;
    if (!referredUserId || referredUserId === event.user_id) {
      return { ok: false, code: 'SELF_REFERRAL_BLOCKED', message: 'Self-referral or missing referred user is not permitted.' };
    }
    const duplicateReferral = allEvents.some(
      (e) => e.activity_type === 'ACT03' && e.status !== 'REJECTED' && e.event_payload?.referred_user_id === referredUserId
    );
    if (duplicateReferral) {
      return { ok: false, code: 'DUPLICATE_REFERRAL', message: 'This referred user has already generated a referral reward.' };
    }
  }

  if (event.activity_type === 'ACT12' || event.activity_type === 'ACT13') {
    const targetOwnerId = event.event_payload?.target_owner_id;
    if (targetOwnerId && targetOwnerId === event.user_id) {
      return { ok: false, code: 'SELF_ENGAGEMENT_BLOCKED', message: 'Self-generated engagement cannot earn rewards.' };
    }
    if (event.activity_type === 'ACT13' && !String(event.event_payload?.content || '').trim()) {
      return { ok: false, code: 'EMPTY_INTERACTION', message: 'Empty status updates are not eligible for rewards.' };
    }
  }

  if (event.evidence_ref && typeof event.evidence_ref === 'string' && event.evidence_ref.trim()) {
    const dupEvidence = allEvents.some(
      (e) => e.evidence_ref && e.evidence_ref === event.evidence_ref && e.activity_type === event.activity_type && e.status !== 'REJECTED'
    );
    if (dupEvidence) {
      return { ok: false, code: 'DUPLICATE_EVIDENCE', message: 'Duplicate evidence reference detected.' };
    }
  }

  return { ok: true, idempotencyKey };
};

export const ROLE_HIERARCHY = {
  REVIEWER: ['REVIEWER', 'REWARD_MANAGER', 'ADMIN'],
  REWARD_MANAGER: ['REWARD_MANAGER', 'ADMIN'],
  TREASURY: ['TREASURY', 'ADMIN'],
  ADMIN: ['ADMIN']
};

export const hasBamboonomicRole = (actor, requiredRole) => {
  if (!actor) return false;
  const roleUpper = String(actor.bamboonomicRole || actor.role || '').toUpperCase();
  const isAdmin =
    actor.isAdmin === true ||
    roleUpper === 'ADMIN' ||
    roleUpper === 'ADMIN_YAYASAN' ||
    roleUpper === 'SUPERADMIN' ||
    roleUpper === 'OWNER' ||
    actor.username === 'admin_yayasan';

  if (isAdmin) return true;

  const allowed = ROLE_HIERARCHY[requiredRole] || [];
  if (allowed.includes(roleUpper)) return true;
  if (requiredRole === 'REVIEWER' && actor.isValidator && (actor.stakedBalance || 0) >= 10) return true;
  return false;
};
