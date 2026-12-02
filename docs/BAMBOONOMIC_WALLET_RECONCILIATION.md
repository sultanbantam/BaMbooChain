# BAMBOONOMIC — WALLET RECONCILIATION

## 1. Wallet Status Model
Implemented `WALLET_STATUS` in `src/services/bamboonomic/bamboonomicCore.js`:
- `INTERNAL_ONLY`: Default for addresses created by `createMockWalletAddress()` in `AuthContext.jsx`. Preserved untouched (`canReceiveOnChain: false`).
- `EXTERNAL_CONNECTED`: User connected an external EVM wallet and proved ownership via `ethers.verifyMessage` signature challenge (`api/bamboonomic/link-wallet`). Cannot be reassigned to another account (`WALLET_ALREADY_LINKED`).
- `CUSTODIAL_VERIFIED`: Reserved for future audited custodial verification.

## 2. Balance Separation
Displayed distinctly in `BamboonomicDashboardPage.jsx` and computed in `getReconciliationReport`:
- **Internal BMC Balance:** `users.bmcBalance` (off-chain Firestore ledger).
- **Bamboonomic Approved Reward:** Net `CREDIT - REVERSAL` in `reward_ledger` (integer micro-BMC).
- **Claimable Reward:** `Net Approved - CLAIM_DEBIT`.
- **On-Chain BMC Balance:** Live BSC `balanceOf()` from `Web3Context.jsx`.
- **Confirmed Blockchain Payout:** `reward_payouts` where `status === 'CONFIRMED'`.
