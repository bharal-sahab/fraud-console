/** Economic assumptions — issuer perspective. All tunable; defaults only here. */
export type Assumptions = {
  interchangeRate: number;
  disputeOpsCost: number;
  falseDeclineRelationshipCost: number;
  abandonmentRelationshipCost: number;
  stepUpOpsCost: number;
  stepUpCompletionLegit: number;
  stepUpCompletionFraud: number;
};

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  interchangeRate: 0.015, // typical US consumer interchange, not a measured book
  disputeOpsCost: 25, // ops to run a fraud dispute, independent of amount
  falseDeclineRelationshipCost: 8, // thesis dial; includes foregone interchange — do not add interchange again on genuine declines
  abandonmentRelationshipCost: 2, // softer relationship hit for an abandoned challenge
  stepUpOpsCost: 0.1, // 3DS challenge issuance
  stepUpCompletionLegit: 0.75, // genuine customers who finish the challenge
  stepUpCompletionFraud: 0.05, // fraudsters who defeat it
};
