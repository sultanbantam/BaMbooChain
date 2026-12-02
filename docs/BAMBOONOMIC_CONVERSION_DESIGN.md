# BAMBOONOMIC — STAGE 2 ON-CHAIN CONVERSION DESIGN (DESIGN ONLY)

**Status:** Schema & policy design only. **Conversion is NOT active** and `conversionRatio` remains unset until approved by the project owner.

## Proposed Collections (Read-Only / Inactive in Stage 1)

1. **`reward_conversion_policies`**
   - `policyId`, `conversionRatio` (unset/null until owner approval), `minimumConversion`, `effectiveFrom`, `effectiveUntil`, `status` (`DRAFT` | `ACTIVE` | `PAUSED`), `approvedBy`, `approvedAt`.
2. **`reward_conversion_snapshots`**
   - `snapshotId`, `uid`, `internalWalletAddress`, `eligibleMicroBmc`, `reservedMicroBmc`, `snapshotAt`, `policyId`, `status`.
3. **`reward_conversion_requests`**
   - `requestId`, `uid`, `snapshotId`, `destinationWallet` (must be `EXTERNAL_CONNECTED`), `signatureVerification`, `requestedMicroBmc`, `expectedBmcAmount`, `status` (`PENDING` | `APPROVED` | `REJECTED` | `PAID`), `createdAt`, `reviewedAt`.
4. **`reward_conversion_payouts`**
   - `payoutId`, `requestId`, `destinationWallet`, `amount`, `chainId` (`56`), `transactionHash`, `status` (`QUEUED` | `SUBMITTED` | `CONFIRMED` | `FAILED`), `confirmedAt`.
