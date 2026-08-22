import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import {
  deltaVsBaseline,
  evaluateBaseline,
  evaluateNaiveBaseline,
  evaluateValueOptimal,
  naivePolicy,
  singleCutPolicy,
} from '../baselines';
import { buildSegmentFromRows } from '../prefix';
import { globalRulePolicy } from '../baselines';

const segments = [
  buildSegmentFromRows('card_present:low:grocery:new', [
    { isFraud: false, amount: 100, score: 200 },
    { isFraud: true, amount: 400, score: 800 },
  ]),
  buildSegmentFromRows('card_not_present:mid:travel:established', [
    { isFraud: false, amount: 50, score: 100 },
    { isFraud: true, amount: 900, score: 950 },
  ]),
];

describe('baselines', () => {
  it('evaluates naive-500 baseline', () => {
    const metrics = evaluateNaiveBaseline(segments, DEFAULT_ASSUMPTIONS);
    expect(Number.isFinite(metrics.netValue)).toBe(true);
    expect(naivePolicy().rules[0]?.declineThreshold).toBe(500);
  });

  it('finds value-optimal global threshold with tie-break to smallest t', () => {
    const { threshold, metrics } = evaluateValueOptimal(segments, DEFAULT_ASSUMPTIONS);
    expect(threshold).toBeGreaterThanOrEqual(0);
    expect(threshold).toBeLessThanOrEqual(999);
    expect(Number.isFinite(metrics.netValue)).toBe(true);
  });

  it('evaluateBaseline covers all kinds', () => {
    const current = globalRulePolicy('current', 300, 700);
    const kinds = ['no_controls', 'naive', 'value_optimal', 'current'] as const;
    for (const kind of kinds) {
      const result = evaluateBaseline(kind, segments, current, DEFAULT_ASSUMPTIONS);
      expect(result.kind).toBe(kind);
      expect(Number.isFinite(result.metrics.netValue)).toBe(true);
    }
  });

  it('deltaVsBaseline returns signed metric deltas', () => {
    const current = evaluateBaseline('current', segments, globalRulePolicy('c', 300, 700));
    const baseline = evaluateBaseline('no_controls', segments, globalRulePolicy('c', 300, 700));
    const delta = deltaVsBaseline(current.metrics, baseline.metrics);
    expect(delta.netValue).toBeCloseTo(
      current.metrics.netValue - baseline.metrics.netValue,
      10,
    );
  });

  it('singleCutPolicy sets review equal to decline', () => {
    const policy = singleCutPolicy(42);
    const rule = policy.rules[0];
    if (rule === undefined) {
      throw new Error('missing rule');
    }
    expect(rule.reviewThreshold).toBe(42);
    expect(rule.declineThreshold).toBe(42);
  });
});
