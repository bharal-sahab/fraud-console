import { create } from 'zustand';
import { DEFAULT_ASSUMPTIONS } from '@/lib/engine/assumptions';
import {
  evaluateNoControls,
  evaluateNaiveBaseline,
  evaluateValueOptimal,
  globalRulePolicy,
  singleCutPolicy,
  type BaselineKind,
} from '@/lib/engine/baselines';
import { computeWaterfall, metricDelta, type MetricDelta, type PolicyMetrics, type WaterfallStep } from '@/lib/engine/metrics';
import { evaluatePolicy, type SegmentData } from '@/lib/engine/prefix';
import { SCORE_MAX, SCORE_MIN } from '@/lib/engine/score';

export type ResponseCurvePoint = {
  threshold: number;
  netValue: number;
  fraudLoss: number;
  falseDeclineCost: number;
};

export type PrecomputedEvaluations = {
  noControls: PolicyMetrics;
  naive: PolicyMetrics;
  valueOptimalThreshold: number;
  valueOptimal: PolicyMetrics;
  responseCurve: ResponseCurvePoint[];
};

export type WaterfallStepCounts = {
  noControlsTotal: number;
  fraudLossAvoided: number;
  falseDeclineCount: number;
  stepUpCount: number;
  abandonmentCount: number;
  netTotal: number;
};

export type PolicyStoreState = {
  segments: SegmentData[] | null;
  precomputed: PrecomputedEvaluations | null;
  reviewThreshold: number;
  declineThreshold: number;
  baselineKind: BaselineKind;
  current: PolicyMetrics | null;
  delta: MetricDelta | null;
  waterfall: WaterfallStep[] | null;
  waterfallCounts: WaterfallStepCounts | null;
  initializeSegments: (segments: SegmentData[]) => void;
  setReviewThreshold: (value: number) => void;
  setDeclineThreshold: (value: number) => void;
  setBaselineKind: (kind: BaselineKind) => void;
};

function clampThreshold(value: number): number {
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.round(value)));
}

function buildPrecomputed(segments: SegmentData[]): PrecomputedEvaluations {
  const noControls = evaluateNoControls(segments, DEFAULT_ASSUMPTIONS);
  const naive = evaluateNaiveBaseline(segments, DEFAULT_ASSUMPTIONS);
  const optimal = evaluateValueOptimal(segments, DEFAULT_ASSUMPTIONS);

  const responseCurve: ResponseCurvePoint[] = [];
  for (let threshold = SCORE_MIN; threshold <= SCORE_MAX; threshold += 1) {
    const metrics = evaluatePolicy(segments, singleCutPolicy(threshold), DEFAULT_ASSUMPTIONS);
    responseCurve.push({
      threshold,
      netValue: metrics.netValue,
      fraudLoss: metrics.fraudLoss,
      falseDeclineCost: Math.abs(metrics.falseDeclineCost),
    });
  }

  return {
    noControls,
    naive,
    valueOptimalThreshold: optimal.threshold,
    valueOptimal: optimal.metrics,
    responseCurve,
  };
}

function selectedBaselineMetrics(
  kind: BaselineKind,
  precomputed: PrecomputedEvaluations,
  current: PolicyMetrics,
): PolicyMetrics {
  switch (kind) {
    case 'no_controls':
      return precomputed.noControls;
    case 'naive':
      return precomputed.naive;
    case 'value_optimal':
      return precomputed.valueOptimal;
    case 'current':
      return current;
  }
}

function totalTransactionCount(metrics: PolicyMetrics): number {
  const { approve, stepUp, decline } = metrics.bands;
  return (
    approve.legitCount +
    approve.fraudCount +
    stepUp.legitCount +
    stepUp.fraudCount +
    decline.legitCount +
    decline.fraudCount
  );
}

function buildWaterfallCounts(noControls: PolicyMetrics, current: PolicyMetrics): WaterfallStepCounts {
  const { stepUp } = current.bands;
  return {
    noControlsTotal: totalTransactionCount(noControls),
    fraudLossAvoided:
      noControls.bands.approve.fraudCount +
      noControls.bands.stepUp.fraudCount -
      current.bands.approve.fraudCount -
      current.bands.stepUp.fraudCount,
    falseDeclineCount: current.falseDeclineCount,
    stepUpCount: stepUp.legitCount + stepUp.fraudCount,
    abandonmentCount: Math.round(current.expectedAbandonmentCount),
    netTotal: totalTransactionCount(current),
  };
}

function evaluateAndCommit(
  segments: SegmentData[],
  precomputed: PrecomputedEvaluations,
  reviewThreshold: number,
  declineThreshold: number,
  baselineKind: BaselineKind,
): Pick<
  PolicyStoreState,
  'current' | 'delta' | 'waterfall' | 'waterfallCounts' | 'reviewThreshold' | 'declineThreshold'
> {
  const policy = globalRulePolicy('Current policy', reviewThreshold, declineThreshold);
  const current = evaluatePolicy(segments, policy, DEFAULT_ASSUMPTIONS);
  const baseline = selectedBaselineMetrics(baselineKind, precomputed, current);
  const delta = metricDelta(current, baseline);
  const waterfall = computeWaterfall(precomputed.noControls.netValue, current);
  const waterfallCounts = buildWaterfallCounts(precomputed.noControls, current);

  return {
    reviewThreshold,
    declineThreshold,
    current,
    delta,
    waterfall,
    waterfallCounts,
  };
}

function runPolicyUpdate(
  set: (partial: Partial<PolicyStoreState>) => void,
  get: () => PolicyStoreState,
  reviewThreshold: number,
  declineThreshold: number,
): void {
  const { segments, precomputed, baselineKind } = get();
  if (segments === null || precomputed === null) {
    return;
  }

  if (typeof performance !== 'undefined') {
    performance.clearMarks('policy-update-start');
    performance.clearMarks('policy-update-end');
    performance.mark('policy-update-start');
  }

  const review = clampThreshold(Math.min(reviewThreshold, declineThreshold));
  const decline = clampThreshold(Math.max(declineThreshold, review));

  set(evaluateAndCommit(segments, precomputed, review, decline, baselineKind));
}

export const usePolicyStore = create<PolicyStoreState>((set, get) => ({
  segments: null,
  precomputed: null,
  reviewThreshold: 400,
  declineThreshold: 700,
  baselineKind: 'no_controls',
  current: null,
  delta: null,
  waterfall: null,
  waterfallCounts: null,

  initializeSegments: (segments) => {
    const precomputed = buildPrecomputed(segments);
    const initial = evaluateAndCommit(segments, precomputed, 400, 700, 'no_controls');
    set({
      segments,
      precomputed,
      ...initial,
    });
  },

  setReviewThreshold: (value) => {
    const { declineThreshold } = get();
    const reviewThreshold = clampThreshold(Math.min(value, declineThreshold));
    runPolicyUpdate(set, get, reviewThreshold, declineThreshold);
  },

  setDeclineThreshold: (value) => {
    const { reviewThreshold } = get();
    const declineThreshold = clampThreshold(Math.max(value, reviewThreshold));
    runPolicyUpdate(set, get, reviewThreshold, declineThreshold);
  },

  setBaselineKind: (kind) => {
    const state = get();
    if (state.segments === null || state.precomputed === null || state.current === null) {
      set({ baselineKind: kind });
      return;
    }
    const baseline = selectedBaselineMetrics(kind, state.precomputed, state.current);
    set({
      baselineKind: kind,
      delta: metricDelta(state.current, baseline),
    });
  },
}));

/** Test-only helper to evaluate policy without React. */
export function evaluateForTest(
  segments: SegmentData[],
  reviewThreshold: number,
  declineThreshold: number,
): PolicyMetrics {
  const policy = globalRulePolicy('test', reviewThreshold, declineThreshold);
  return evaluatePolicy(segments, policy, DEFAULT_ASSUMPTIONS);
}

/** Test-only helper mirroring store clamp rules. */
export function clampReviewDecline(
  reviewThreshold: number,
  declineThreshold: number,
): { reviewThreshold: number; declineThreshold: number } {
  const review = clampThreshold(Math.min(reviewThreshold, declineThreshold));
  const decline = clampThreshold(Math.max(declineThreshold, review));
  return { reviewThreshold: review, declineThreshold: decline };
}
