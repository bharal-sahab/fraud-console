import type { Assumptions } from './assumptions';
import { DEFAULT_ASSUMPTIONS } from './assumptions';
import { metricDelta, type MetricDelta, type PolicyMetrics } from './metrics';
import {
  evaluateApproveAll,
  evaluatePolicy,
  type SegmentData,
} from './prefix';
import { NAIVE_THRESHOLD, SCORE_MAX, SCORE_MIN } from './score';
import type { Policy, Rule } from './policy';

export type BaselineKind = 'no_controls' | 'naive' | 'value_optimal' | 'current';

export type BaselineResult = {
  kind: BaselineKind;
  metrics: PolicyMetrics;
  policy: Policy | null;
  optimalThreshold: number | null;
};

export function evaluateNoControls(
  segments: readonly SegmentData[],
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): PolicyMetrics {
  return evaluateApproveAll(segments, assumptions);
}

export function evaluateNaiveBaseline(
  segments: readonly SegmentData[],
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): PolicyMetrics {
  const policy = naivePolicy();
  return evaluatePolicy(segments, policy, assumptions);
}

export function naivePolicy(): Policy {
  return {
    name: 'Naive 500',
    rules: [
      {
        segmentId: 'global',
        reviewThreshold: NAIVE_THRESHOLD,
        declineThreshold: NAIVE_THRESHOLD,
      },
    ],
  };
}

export function evaluateValueOptimal(
  segments: readonly SegmentData[],
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): { metrics: PolicyMetrics; threshold: number; policy: Policy } {
  let bestThreshold = SCORE_MIN;
  let bestMetrics = evaluatePolicy(segments, singleCutPolicy(SCORE_MIN), assumptions);

  for (let t = SCORE_MIN + 1; t <= SCORE_MAX; t += 1) {
    const metrics = evaluatePolicy(segments, singleCutPolicy(t), assumptions);
    if (metrics.netValue > bestMetrics.netValue) {
      bestThreshold = t;
      bestMetrics = metrics;
    }
  }

  return {
    threshold: bestThreshold,
    metrics: bestMetrics,
    policy: singleCutPolicy(bestThreshold),
  };
}

export function singleCutPolicy(threshold: number): Policy {
  return {
    name: `Single cut ${threshold}`,
    rules: [
      {
        segmentId: 'global',
        reviewThreshold: threshold,
        declineThreshold: threshold,
      },
    ],
  };
}

export function evaluateBaseline(
  kind: BaselineKind,
  segments: readonly SegmentData[],
  currentPolicy: Policy,
  assumptions: Assumptions = DEFAULT_ASSUMPTIONS,
): BaselineResult {
  switch (kind) {
    case 'no_controls':
      return {
        kind,
        metrics: evaluateNoControls(segments, assumptions),
        policy: null,
        optimalThreshold: null,
      };
    case 'naive':
      return {
        kind,
        metrics: evaluateNaiveBaseline(segments, assumptions),
        policy: naivePolicy(),
        optimalThreshold: NAIVE_THRESHOLD,
      };
    case 'value_optimal': {
      const optimal = evaluateValueOptimal(segments, assumptions);
      return {
        kind,
        metrics: optimal.metrics,
        policy: optimal.policy,
        optimalThreshold: optimal.threshold,
      };
    }
    case 'current':
      return {
        kind,
        metrics: evaluatePolicy(segments, currentPolicy, assumptions),
        policy: currentPolicy,
        optimalThreshold: null,
      };
  }
}

export function deltaVsBaseline(
  current: PolicyMetrics,
  baseline: PolicyMetrics,
): MetricDelta {
  return metricDelta(current, baseline);
}

export function globalRulePolicy(
  name: string,
  reviewThreshold: number,
  declineThreshold: number,
): Policy {
  const rule: Rule = {
    segmentId: 'global',
    reviewThreshold,
    declineThreshold,
  };
  return { name, rules: [rule] };
}
