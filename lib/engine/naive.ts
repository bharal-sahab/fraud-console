import type { Assumptions } from './assumptions';
import { decide } from './decide';
import { computeMetrics, type PolicyMetrics } from './metrics';
import { resolveRuleForSegment, type Policy } from './policy';
import type { SegmentData } from './prefix';
import { ZERO_BAND, type BandTotals } from './economics';

/** Raw transaction for naive full-scan evaluation (tests only). */
export type NaiveTransaction = {
  score: number;
  amount: number;
  isFraud: boolean;
  segmentId: string;
};

function addBand(target: BandTotals, source: BandTotals): void {
  target.fraudCount += source.fraudCount;
  target.legitCount += source.legitCount;
  target.fraudAmount += source.fraudAmount;
  target.legitAmount += source.legitAmount;
}

function txnToBand(isFraud: boolean, amount: number): BandTotals {
  return isFraud
    ? { fraudCount: 1, legitCount: 0, fraudAmount: amount, legitAmount: 0 }
    : { fraudCount: 0, legitCount: 1, fraudAmount: 0, legitAmount: amount };
}

/**
 * Full-scan policy evaluation — O(n) per call.
 * Used only by tests to verify prefix-sum correctness.
 */
export function evaluateNaive(
  transactions: readonly NaiveTransaction[],
  policy: Policy,
  assumptions: Assumptions,
): PolicyMetrics {
  const bands = {
    approve: { ...ZERO_BAND },
    stepUp: { ...ZERO_BAND },
    decline: { ...ZERO_BAND },
  };

  for (const txn of transactions) {
    const rule = resolveRuleForSegment(policy, txn.segmentId);
    const decision = decide(txn.score, rule);
    const band = txnToBand(txn.isFraud, txn.amount);

    switch (decision) {
      case 'APPROVE':
        addBand(bands.approve, band);
        break;
      case 'STEP_UP':
        addBand(bands.stepUp, band);
        break;
      case 'DECLINE':
        addBand(bands.decline, band);
        break;
    }
  }

  return computeMetrics(bands, assumptions);
}

export function segmentsToTransactions(segments: readonly SegmentData[]): NaiveTransaction[] {
  const result: NaiveTransaction[] = [];

  for (const segment of segments) {
    const rows: { score: number; amount: number; isFraud: boolean }[] = [];

    let prevFraudCount = 0;
    let prevLegitCount = 0;
    let prevFraudAmount = 0;
    let prevLegitAmount = 0;

    for (let i = 0; i < segment.n; i += 1) {
      const fraudCount = segment.cumFraudCount[i] ?? 0;
      const legitCount = segment.cumLegitCount[i] ?? 0;
      const fraudAmount = segment.cumFraudAmount[i] ?? 0;
      const legitAmount = segment.cumLegitAmount[i] ?? 0;
      const score = segment.scores[i] ?? 0;

      const deltaFraud = fraudCount - prevFraudCount;
      const deltaLegit = legitCount - prevLegitCount;
      const deltaFraudAmount = fraudAmount - prevFraudAmount;
      const deltaLegitAmount = legitAmount - prevLegitAmount;

      if (deltaFraud === 1) {
        rows.push({ score, amount: deltaFraudAmount, isFraud: true });
      } else if (deltaLegit === 1) {
        rows.push({ score, amount: deltaLegitAmount, isFraud: false });
      }

      prevFraudCount = fraudCount;
      prevLegitCount = legitCount;
      prevFraudAmount = fraudAmount;
      prevLegitAmount = legitAmount;
    }

    for (const row of rows) {
      result.push({ ...row, segmentId: segment.id });
    }
  }

  return result;
}

export function populationTotals(segments: readonly SegmentData[]): BandTotals {
  const totals: BandTotals = { ...ZERO_BAND };
  for (const segment of segments) {
    const last = segment.n - 1;
    totals.fraudCount += segment.cumFraudCount[last] ?? 0;
    totals.legitCount += segment.cumLegitCount[last] ?? 0;
    totals.fraudAmount += segment.cumFraudAmount[last] ?? 0;
    totals.legitAmount += segment.cumLegitAmount[last] ?? 0;
  }
  return totals;
}
