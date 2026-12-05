# BAMBOONOMIC — INTERNAL REWARD WALLET ARCHITECTURE (STAGE 1 & STAGE 2)

## 1. Two-Stage BMC Ownership Model

### Stage 1 — Internal Reward Wallet (Current System)
- Every registered BaMbooChain user (`users/{uid}`) receives an internal wallet identity (`walletAddress`, default status `INTERNAL_ONLY`).
- Stores internal BMC airdrop allocations, Bamboonomic activity rewards, referral rewards, KoDiBa rewards, and ecosystem contributions.
- **Not** an externally controlled blockchain wallet; requires no private key or mnemonic and does not receive on-chain BSC transfers.
- Preserved intact: existing `users/{uid}.walletAddress`, `bmcBalance`, `transactions`, and `claimedReferrals` are never overwritten or replaced.

### Stage 2 — Future On-Chain BMC Conversion (Design Only)
- Activated only after ecosystem readiness and explicit conversion policy approval.
- Users may optionally connect and verify an external BNB Smart Chain wallet (`EXTERNAL_CONNECTED` via `ethers.verifyMessage`).
- External wallet connection is **never** forced during registration or normal Stage 1 reward collection.

## 2. Ledger & Balance Separation (Integer Micro-BMC)
1. **Internal Wallet Identity:** `users/{uid}.walletAddress` (`INTERNAL_ONLY`).
2. **Internal BMC Balance:** `users/{uid}.bmcBalance`.
3. **Reward Allocation:** `reward_allocations` per `ACT01`–`ACT17` (sum = 100% / 10,000 bps).
4. **Approved Reward:** Net `CREDIT` entries in `reward_ledger`.
5. **Claimable Internal Reward:** `Net Approved - Reserved/Claimed`.
6. **Reserved Reward:** `reward_claims` in `PENDING` / `APPROVED` / `PROCESSING`.
7. **Reversed Reward:** `REVERSAL` entries in `reward_ledger` (never silently deleted).
8. **Converted Reward:** `0` in Stage 1 (reserved for Stage 2 `reward_conversion_requests`).
9. **Actual On-Chain BMC Balance:** Live BSC `balanceOf()` from `Web3Context` (`0x812d9709f0A53982606b823Ee61d5CA216F7F9c0`), shown only when an external wallet is connected.
