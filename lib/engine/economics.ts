import type { Assumptions } from './assumptions';

/** Count/amount aggregates for one decision band. */
export type BandTotals = {
  fraudCount: number;
  legitCount: number;
  fraudAmount: number;
  legitAmount: number;
};

export const ZERO_BAND: BandTotals = {
  fraudCount: 0,
  legitCount: 0,
  fraudAmount: 0,
  legitAmount: 0,
};

export type BandBreakdown = {
  approve: BandTotals;
  stepUp: BandTotals;
  decline: BandTotals;
};

/** Per-band ledger when the band is known to be a single decision type. */
export function approveBandLedger(band: BandTotals, assumptions: Assumptions): number {
  return (
    band.legitAmount * assumptions.interchangeRate -
    band.fraudAmount -
    band.fraudCount * assumptions.disputeOpsCost
  );
}

export function stepUpBandLedger(band: BandTotals, assumptions: Assumptions): number {
  const {
    interchangeRate,
    disputeOpsCost,
    abandonmentRelationshipCost,
    stepUpOpsCost,
    stepUpCompletionLegit,
    stepUpCompletionFraud,
  } = assumptions;

  const legitPart =
    stepUpCompletionLegit * (band.legitAmount * interchangeRate - band.legitCount * stepUpOpsCost) +
    (1 - stepUpCompletionLegit) *
      (-band.legitCount * stepUpOpsCost - band.legitCount * abandonmentRelationshipCost);

  const fraudPart =
    stepUpCompletionFraud *
      (-band.fraudAmount - band.fraudCount * disputeOpsCost - band.fraudCount * stepUpOpsCost) +
    (1 - stepUpCompletionFraud) * (-band.fraudCount * stepUpOpsCost);

  return legitPart + fraudPart;
}

/** Genuine declines: foregone interchange is inside falseDeclineRelationshipCost — not subtracted again. */
export function declineBandLedger(band: BandTotals, assumptions: Assumptions): number {
  return -band.legitCount * assumptions.falseDeclineRelationshipCost;
}

export function totalBandLedger(
  approve: BandTotals,
  stepUp: BandTotals,
  decline: BandTotals,
  assumptions: Assumptions,
): number {
  return (
    approveBandLedger(approve, assumptions) +
    stepUpBandLedger(stepUp, assumptions) +
    declineBandLedger(decline, assumptions)
  );
}

/** Single-transaction expected ledger (deterministic expectation, not sampled). */
export function transactionLedgerValue(
  isFraud: boolean,
  amount: number,
  decision: 'APPROVE' | 'STEP_UP' | 'DECLINE',
  assumptions: Assumptions,
): number {
  const band: BandTotals = isFraud
    ? { fraudCount: 1, legitCount: 0, fraudAmount: amount, legitAmount: 0 }
    : { fraudCount: 0, legitCount: 1, fraudAmount: 0, legitAmount: amount };

  switch (decision) {
    case 'APPROVE':
      return approveBandLedger(band, assumptions);
    case 'STEP_UP':
      return stepUpBandLedger(band, assumptions);
    case 'DECLINE':
      return declineBandLedger(band, assumptions);
  }
}
