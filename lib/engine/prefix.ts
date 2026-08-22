import type { Assumptions } from './assumptions';
import { ZERO_BAND, type BandBreakdown, type BandTotals } from './economics';
import { computeMetrics, type PolicyMetrics } from './metrics';
import { resolveRuleForSegment, type Policy } from './policy';

/** Prefix-sum segment data matching the artifact shape. */
export type SegmentData = {
  id: string;
  n: number;
  scores: readonly number[];
  cumFraudCount: readonly number[];
  cumLegitCount: readonly number[];
  cumFraudAmount: readonly number[];
  cumLegitAmount: readonly number[];
};

/** Last index i with scores[i] >= threshold, or -1 if none. Binary search on descending scores. */
export function prefixIndex(scores: readonly number[], threshold: number): number {
  let lo = 0;
  let hi = scores.length - 1;
  let result = -1;

  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const score = scores[mid];
    if (score === undefined) {
      break;
    }
    if (score >= threshold) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return result;
}

export function prefixAt(segment: SegmentData, threshold: number): BandTotals {
  const idx = prefixIndex(segment.scores, threshold);
  if (idx === -1) {
    return ZERO_BAND;
  }

  return {
    fraudCount: segment.cumFraudCount[idx] ?? 0,
    legitCount: segment.cumLegitCount[idx] ?? 0,
    fraudAmount: segment.cumFraudAmount[idx] ?? 0,
    legitAmount: segment.cumLegitAmount[idx] ?? 0,
  };
}

export function segmentTotals(segment: SegmentData): BandTotals {
  const last = segment.n - 1;
  return {
    fraudCount: segment.cumFraudCount[last] ?? 0,
    legitCount: segment.cumLegitCount[last] ?? 0,
    fraudAmount: segment.cumFraudAmount[last] ?? 0,
    legitAmount: segment.cumLegitAmount[last] ?? 0,
  };
}

function subtractBands(a: BandTotals, b: BandTotals): BandTotals {
  return {
    fraudCount: a.fraudCount - b.fraudCount,
    legitCount: a.legitCount - b.legitCount,
    fraudAmount: a.fraudAmount - b.fraudAmount,
    legitAmount: a.legitAmount - b.legitAmount,
  };
}

export function bandsForRule(
  segment: SegmentData,
  reviewThreshold: number,
  declineThreshold: number,
): BandBreakdown {
  const totals = segmentTotals(segment);
  const atDecline = prefixAt(segment, declineThreshold);
  const atReview = prefixAt(segment, reviewThreshold);

  return {
    decline: atDecline,
    stepUp: subtractBands(atReview, atDecline),
    approve: subtractBands(totals, atReview),
  };
}

export function aggregateBandsForPolicy(
  segments: readonly SegmentData[],
  policy: Policy,
): BandBreakdown {
  const result: BandBreakdown = {
    approve: { ...ZERO_BAND },
    stepUp: { ...ZERO_BAND },
    decline: { ...ZERO_BAND },
  };

  for (const segment of segments) {
    const rule = resolveRuleForSegment(policy, segment.id);
    const bands = bandsForRule(segment, rule.reviewThreshold, rule.declineThreshold);

    for (const key of ['approve', 'stepUp', 'decline'] as const) {
      result[key].fraudCount += bands[key].fraudCount;
      result[key].legitCount += bands[key].legitCount;
      result[key].fraudAmount += bands[key].fraudAmount;
      result[key].legitAmount += bands[key].legitAmount;
    }
  }

  return result;
}

export function evaluatePolicy(
  segments: readonly SegmentData[],
  policy: Policy,
  assumptions: Assumptions,
): PolicyMetrics {
  const bands = aggregateBandsForPolicy(segments, policy);
  return computeMetrics(bands, assumptions);
}

/** Build prefix arrays from raw rows (score descending, inclusive cumsums). */
export type RawRow = {
  score: number;
  amount: number;
  isFraud: boolean;
};

export function buildSegmentFromRows(id: string, rows: readonly RawRow[]): SegmentData {
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  const n = sorted.length;

  const scores: number[] = [];
  const cumFraudCount: number[] = [];
  const cumLegitCount: number[] = [];
  const cumFraudAmount: number[] = [];
  const cumLegitAmount: number[] = [];

  let fraudCount = 0;
  let legitCount = 0;
  let fraudAmount = 0;
  let legitAmount = 0;

  for (const row of sorted) {
    scores.push(row.score);
    if (row.isFraud) {
      fraudCount += 1;
      fraudAmount += row.amount;
    } else {
      legitCount += 1;
      legitAmount += row.amount;
    }
    cumFraudCount.push(fraudCount);
    cumLegitCount.push(legitCount);
    cumFraudAmount.push(fraudAmount);
    cumLegitAmount.push(legitAmount);
  }

  return {
    id,
    n,
    scores,
    cumFraudCount,
    cumLegitCount,
    cumFraudAmount,
    cumLegitAmount,
  };
}

export function evaluateApproveAll(
  segments: readonly SegmentData[],
  assumptions: Assumptions,
): PolicyMetrics {
  const bands: BandBreakdown = {
    approve: { ...ZERO_BAND },
    stepUp: { ...ZERO_BAND },
    decline: { ...ZERO_BAND },
  };

  for (const segment of segments) {
    const totals = segmentTotals(segment);
    bands.approve.fraudCount += totals.fraudCount;
    bands.approve.legitCount += totals.legitCount;
    bands.approve.fraudAmount += totals.fraudAmount;
    bands.approve.legitAmount += totals.legitAmount;
  }

  return computeMetrics(bands, assumptions);
}
