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
import type { Policy } from '@/lib/engine/policy';
import { evaluatePolicy, type SegmentData } from '@/lib/engine/prefix';
import { SCORE_MAX, SCORE_MIN } from '@/lib/engine/score';
import {
  segmentPolicyRows,
  segmentationUnlock,
  segmentOptimalCuts,
  type SegmentationUnlockResult,
  type SegmentCut,
  type SegmentPolicyRow,
} from '@/lib/engine/segments';

export type PolicyMode = 'uniform' | 'segmented';

export type SegmentThresholdOverride = {
  reviewThreshold: number;
  declineThreshold: number;
};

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
  segmentationUnlock: SegmentationUnlockResult;
  segmentOptimalCuts: SegmentCut[];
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
  policyName: string;
  reviewThreshold: number;
  declineThreshold: number;
  baselineKind: BaselineKind;
  policyMode: PolicyMode;
  overrides: Record<string, SegmentThresholdOverride>;
  current: PolicyMetrics | null;
  delta: MetricDelta | null;
  uniformAtSliders: PolicyMetrics | null;
  uniformAtSlidersDelta: MetricDelta | null;
  segmentRows: SegmentPolicyRow[] | null;
  waterfall: WaterfallStep[] | null;
  waterfallCounts: WaterfallStepCounts | null;
  initializeSegments: (segments: SegmentData[]) => void;
  setPolicyName: (name: string) => void;
  setReviewThreshold: (value: number) => void;
  setDeclineThreshold: (value: number) => void;
  setBaselineKind: (kind: BaselineKind) => void;
  setPolicyMode: (mode: PolicyMode) => void;
  setSegmentThresholds: (segmentId: string, review: number, decline: number) => void;
  clearSegmentOverride: (segmentId: string) => void;
  applySegmentOptimal: () => void;
};

function clampThreshold(value: number): number {
  return Math.min(SCORE_MAX, Math.max(SCORE_MIN, Math.round(value)));
}

export function buildPolicyFromState(
  policyName: string,
  reviewThreshold: number,
  declineThreshold: number,
  policyMode: PolicyMode,
  overrides: Record<string, SegmentThresholdOverride>,
): Policy {
  const rules = [
    {
      segmentId: 'global',
      reviewThreshold,
      declineThreshold,
    },
  ];

  if (policyMode === 'segmented') {
    for (const [segmentId, thresholds] of Object.entries(overrides)) {
      rules.push({
        segmentId,
        reviewThreshold: thresholds.reviewThreshold,
        declineThreshold: thresholds.declineThreshold,
      });
    }
  }

  return { name: policyName, rules };
}

function buildPrecomputed(segments: SegmentData[]): PrecomputedEvaluations {
  const noControls = evaluateNoControls(segments, DEFAULT_ASSUMPTIONS);
  const naive = evaluateNaiveBaseline(segments, DEFAULT_ASSUMPTIONS);
  const optimal = evaluateValueOptimal(segments, DEFAULT_ASSUMPTIONS);
  const unlock = segmentationUnlock(segments, DEFAULT_ASSUMPTIONS);
  const cuts = segmentOptimalCuts(segments, DEFAULT_ASSUMPTIONS);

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
    segmentationUnlock: unlock,
    segmentOptimalCuts: cuts,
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

type PolicyEvaluationSnapshot = Pick<
  PolicyStoreState,
  | 'current'
  | 'delta'
  | 'uniformAtSliders'
  | 'uniformAtSlidersDelta'
  | 'segmentRows'
  | 'waterfall'
  | 'waterfallCounts'
  | 'reviewThreshold'
  | 'declineThreshold'
>;

function evaluateAndCommit(
  segments: SegmentData[],
  precomputed: PrecomputedEvaluations,
  policyName: string,
  reviewThreshold: number,
  declineThreshold: number,
  policyMode: PolicyMode,
  overrides: Record<string, SegmentThresholdOverride>,
  baselineKind: BaselineKind,
): PolicyEvaluationSnapshot {
  const review = clampThreshold(Math.min(reviewThreshold, declineThreshold));
  const decline = clampThreshold(Math.max(declineThreshold, review));

  const policy = buildPolicyFromState(policyName, review, decline, policyMode, overrides);
  const current = evaluatePolicy(segments, policy, DEFAULT_ASSUMPTIONS);

  const uniformPolicy = globalRulePolicy(policyName, review, decline);
  const uniformAtSliders = evaluatePolicy(segments, uniformPolicy, DEFAULT_ASSUMPTIONS);
  const uniformAtSlidersDelta = metricDelta(current, uniformAtSliders);

  const baseline = selectedBaselineMetrics(baselineKind, precomputed, current);
  const delta = metricDelta(current, baseline);
  const waterfall = computeWaterfall(precomputed.noControls.netValue, current);
  const waterfallCounts = buildWaterfallCounts(precomputed.noControls, current);
  const segmentRows = segmentPolicyRows(segments, policy, DEFAULT_ASSUMPTIONS);

  return {
    reviewThreshold: review,
    declineThreshold: decline,
    current,
    delta,
    uniformAtSliders,
    uniformAtSlidersDelta,
    segmentRows,
    waterfall,
    waterfallCounts,
  };
}

function runPolicyUpdate(
  set: (partial: Partial<PolicyStoreState>) => void,
  get: () => PolicyStoreState,
  partial: Partial<
    Pick<
      PolicyStoreState,
      'reviewThreshold' | 'declineThreshold' | 'policyMode' | 'overrides' | 'policyName'
    >
  > = {},
): void {
  const state = get();
  const { segments, precomputed, baselineKind } = state;
  if (segments === null || precomputed === null) {
    if (Object.keys(partial).length > 0) {
      set(partial);
    }
    return;
  }

  if (typeof performance !== 'undefined') {
    performance.clearMarks('policy-update-start');
    performance.clearMarks('policy-update-end');
    performance.mark('policy-update-start');
  }

  const next = {
    policyName: partial.policyName ?? state.policyName,
    reviewThreshold: partial.reviewThreshold ?? state.reviewThreshold,
    declineThreshold: partial.declineThreshold ?? state.declineThreshold,
    policyMode: partial.policyMode ?? state.policyMode,
    overrides: partial.overrides ?? state.overrides,
  };

  set({
    ...evaluateAndCommit(
      segments,
      precomputed,
      next.policyName,
      next.reviewThreshold,
      next.declineThreshold,
      next.policyMode,
      next.overrides,
      baselineKind,
    ),
    policyName: next.policyName,
    policyMode: next.policyMode,
    overrides: next.overrides,
  });
}

export const usePolicyStore = create<PolicyStoreState>((set, get) => ({
  segments: null,
  precomputed: null,
  policyName: 'Current policy',
  reviewThreshold: 400,
  declineThreshold: 700,
  baselineKind: 'no_controls',
  policyMode: 'uniform',
  overrides: {},
  current: null,
  delta: null,
  uniformAtSliders: null,
  uniformAtSlidersDelta: null,
  segmentRows: null,
  waterfall: null,
  waterfallCounts: null,

  initializeSegments: (segments) => {
    const precomputed = buildPrecomputed(segments);
    const initial = evaluateAndCommit(
      segments,
      precomputed,
      'Current policy',
      400,
      700,
      'uniform',
      {},
      'no_controls',
    );
    set({
      segments,
      precomputed,
      policyName: 'Current policy',
      policyMode: 'uniform',
      overrides: {},
      ...initial,
    });
  },

  setPolicyName: (name) => {
    set({ policyName: name });
  },

  setReviewThreshold: (value) => {
    const { declineThreshold } = get();
    const reviewThreshold = clampThreshold(Math.min(value, declineThreshold));
    runPolicyUpdate(set, get, { reviewThreshold });
  },

  setDeclineThreshold: (value) => {
    const { reviewThreshold } = get();
    const declineThreshold = clampThreshold(Math.max(value, reviewThreshold));
    runPolicyUpdate(set, get, { declineThreshold });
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

  setPolicyMode: (mode) => {
    runPolicyUpdate(set, get, { policyMode: mode });
  },

  setSegmentThresholds: (segmentId, review, decline) => {
    const reviewThreshold = clampThreshold(Math.min(review, decline));
    const declineThreshold = clampThreshold(Math.max(decline, review));
    const overrides = {
      ...get().overrides,
      [segmentId]: { reviewThreshold, declineThreshold },
    };
    runPolicyUpdate(set, get, { overrides, policyMode: 'segmented' });
  },

  clearSegmentOverride: (segmentId) => {
    const { overrides, policyMode } = get();
    const nextOverrides = { ...overrides };
    delete nextOverrides[segmentId];
    const nextMode =
      Object.keys(nextOverrides).length === 0 && policyMode === 'segmented'
        ? 'uniform'
        : policyMode;
    runPolicyUpdate(set, get, { overrides: nextOverrides, policyMode: nextMode });
  },

  applySegmentOptimal: () => {
    const { precomputed } = get();
    if (precomputed === null) {
      return;
    }

    const overrides: Record<string, SegmentThresholdOverride> = {};
    for (const cut of precomputed.segmentOptimalCuts) {
      overrides[cut.segmentId] = {
        reviewThreshold: cut.threshold,
        declineThreshold: cut.threshold,
      };
    }

    runPolicyUpdate(set, get, { overrides, policyMode: 'segmented' });
  },
}));

/** Test-only helper to evaluate policy without React. */
export function evaluateForTest(
  segments: SegmentData[],
  reviewThreshold: number,
  declineThreshold: number,
  policyMode: PolicyMode = 'uniform',
  overrides: Record<string, SegmentThresholdOverride> = {},
): PolicyMetrics {
  const policy = buildPolicyFromState('test', reviewThreshold, declineThreshold, policyMode, overrides);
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
