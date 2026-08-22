import type { Assumptions } from './assumptions';
import { DEFAULT_ASSUMPTIONS } from './assumptions';
import { evaluateValueOptimal, singleCutPolicy } from './baselines';
import type { PolicyMetrics } from './metrics';
import { evaluatePolicy, segmentTotals, type SegmentData } from './prefix';
import { resolveRuleForSegment, type Policy, type Rule } from './policy';
import { SCORE_MAX, SCORE_MIN } from './score';

export function segmentVolume(segment: SegmentData): number {
  return segment.n;
}

export function segmentFraudRate(segment: SegmentData): number {
  const totals = segmentTotals(segment);
  const volume = segment.n;
  return volume > 0 ? totals.fraudCount / volume : 0;
}

export function evaluateSegment(
  segment: SegmentData,
  policy: Policy,
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): PolicyMetrics {
  return evaluatePolicy([segment], policy, assumptions);
}

export type SegmentCut = {
  segmentId: string;
  threshold: number;
  netValue: number;
};

export function segmentOptimalCut(
  segment: SegmentData,
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): SegmentCut {
  let bestThreshold = SCORE_MIN;
  let bestNetValue = evaluateSegment(segment, singleCutPolicy(SCORE_MIN), assumptions).netValue;

  for (let threshold = SCORE_MIN + 1; threshold <= SCORE_MAX; threshold += 1) {
    const netValue = evaluateSegment(segment, singleCutPolicy(threshold), assumptions).netValue;
    if (netValue > bestNetValue) {
      bestThreshold = threshold;
      bestNetValue = netValue;
    }
  }

  return {
    segmentId: segment.id,
    threshold: bestThreshold,
    netValue: bestNetValue,
  };
}

export function segmentOptimalCuts(
  segments: readonly SegmentData[],
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): SegmentCut[] {
  return segments.map((segment) => segmentOptimalCut(segment, assumptions));
}

export function segmentOptimalPolicy(cuts: readonly SegmentCut[], name = 'Segment optimal'): Policy {
  const rules: Rule[] = cuts.map((cut) => ({
    segmentId: cut.segmentId,
    reviewThreshold: cut.threshold,
    declineThreshold: cut.threshold,
  }));

  return { name, rules };
}

export type SegmentUnlockContribution = {
  localOptNetValue: number;
  globalOptNetValue: number;
  contribution: number;
};

export type SegmentationUnlockResult = {
  uniform: {
    threshold: number;
    metrics: PolicyMetrics;
    policy: Policy;
  };
  segmented: PolicyMetrics;
  segmentedPolicy: Policy;
  delta: number;
  perSegment: Record<string, SegmentUnlockContribution>;
  topSegmentId: string;
};

export function segmentationUnlock(
  segments: readonly SegmentData[],
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): SegmentationUnlockResult {
  const uniform = evaluateValueOptimal(segments, assumptions);
  const cuts = segmentOptimalCuts(segments, assumptions);
  const segmentedPolicy = segmentOptimalPolicy(cuts);
  const segmented = evaluatePolicy(segments, segmentedPolicy, assumptions);

  const perSegment: Record<string, SegmentUnlockContribution> = {};
  let topSegmentId = segments[0]?.id ?? '';
  let topContribution = Number.NEGATIVE_INFINITY;

  for (const segment of segments) {
    const localCut = cuts.find((cut) => cut.segmentId === segment.id);
    const localOptNetValue =
      localCut?.netValue ??
      evaluateSegment(segment, singleCutPolicy(SCORE_MIN), assumptions).netValue;
    const globalOptNetValue = evaluateSegment(segment, uniform.policy, assumptions).netValue;
    const contribution = localOptNetValue - globalOptNetValue;

    perSegment[segment.id] = {
      localOptNetValue,
      globalOptNetValue,
      contribution,
    };

    if (contribution > topContribution) {
      topContribution = contribution;
      topSegmentId = segment.id;
    }
  }

  const delta = segmented.netValue - uniform.metrics.netValue;

  return {
    uniform: {
      threshold: uniform.threshold,
      metrics: uniform.metrics,
      policy: uniform.policy,
    },
    segmented,
    segmentedPolicy,
    delta,
    perSegment,
    topSegmentId,
  };
}

export type SegmentPolicyRow = {
  id: string;
  n: number;
  fraudRate: number;
  reviewThreshold: number;
  declineThreshold: number;
  netValue: number;
  confrontation: number;
};

export function segmentPolicyRows(
  segments: readonly SegmentData[],
  policy: Policy,
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): SegmentPolicyRow[] {
  return segments.map((segment) => {
    const metrics = evaluateSegment(segment, policy, assumptions);
    const matched = resolveRuleForSegment(policy, segment.id);

    return {
      id: segment.id,
      n: segment.n,
      fraudRate: segmentFraudRate(segment),
      reviewThreshold: matched.reviewThreshold,
      declineThreshold: matched.declineThreshold,
      netValue: metrics.netValue,
      confrontation: metrics.confrontation,
    };
  });
}
