export const rollupPolicy = "prime-management.statement-rollups.v3.1";
export const rwaPolicy = "prime-management.rwa-income.v3.2";
export const allocationRewardsPolicy =
  "prime-management.allocation-rewards.v3.3";
export const offchainPolicy = "prime-management.offchain-accruals.v3.4";
export const archivePolicy = "prime-management.archive-income.v3.5";
export const sparkIncomePolicy = "prime-management.spark-income.v3.6";
export const sparkAmmPolicy = "prime-management.spark-amms.v3.7";
export const sparkStatementPolicy = "prime-management.spark-statement.v3.8";
export const sparkHistoryPolicy = "prime-management.spark-history.v3.9";
export const sparkReconciledPolicy = "prime-management.spark-reconciled.v3.10";
export const sparkReviewPolicy = "prime-management.spark-reviewed.v3.11";
export const sparkReconciledPolicies = [sparkReconciledPolicy, sparkReviewPolicy];
export const sparkHistoryPolicies = [sparkHistoryPolicy, ...sparkReconciledPolicies];
export const sparkStatementPolicies = [
  sparkStatementPolicy,
  ...sparkHistoryPolicies,
];
export const sparkAmmPolicies = [sparkAmmPolicy, ...sparkStatementPolicies];
export const sparkIncomePolicies = [sparkIncomePolicy, ...sparkAmmPolicies];
export const archivePolicies = [archivePolicy, ...sparkIncomePolicies, "grove-entity.events.v1", "skybase-entity.events.v1", "keel-entity.events.v1", "osero-entity.events.v1", "obex-entity.events.v1"];
export const offchainPolicies = [offchainPolicy, ...archivePolicies];
export const allocationRewardsPolicies = [
  allocationRewardsPolicy,
  ...offchainPolicies,
];
export const rwaPolicies = [rwaPolicy, ...allocationRewardsPolicies];
export const rollupPolicies = [rollupPolicy, ...rwaPolicies];
