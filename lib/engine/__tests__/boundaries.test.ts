import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { evaluatePolicy, buildSegmentFromRows } from '../prefix';
import { globalRulePolicy } from '../baselines';
import { assertValidRule } from '../policy';
import { SCORE_MAX } from '../score';

const segment = buildSegmentFromRows('card_present:low:grocery:established', [
  { isFraud: false, amount: 100, score: 500 },
  { isFraud: true, amount: 200, score: 999 },
  { isFraud: false, amount: 50, score: 999 },
]);

describe('threshold boundaries', () => {
  it('review=0 decline=0 declines everyone with s>=0', () => {
    const policy = globalRulePolicy('all-decline', 0, 0);
    const metrics = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    expect(metrics.bands.decline.legitCount + metrics.bands.decline.fraudCount).toBe(3);
    expect(metrics.bands.stepUp.fraudCount + metrics.bands.stepUp.legitCount).toBe(0);
    expect(metrics.netValue).toBeCloseTo(-DEFAULT_ASSUMPTIONS.falseDeclineRelationshipCost * 2, 10);
  });

  it('review=999 decline=999 declines only score 999', () => {
    const policy = globalRulePolicy('top-decline', SCORE_MAX, SCORE_MAX);
    const metrics = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    expect(metrics.bands.decline.fraudCount + metrics.bands.decline.legitCount).toBe(2);
    expect(metrics.bands.stepUp.fraudCount + metrics.bands.stepUp.legitCount).toBe(0);
  });

  it('review==decline yields zero step-up band', () => {
    const policy = globalRulePolicy('no-step-up', 400, 400);
    const metrics = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    expect(metrics.bands.stepUp.fraudCount).toBe(0);
    expect(metrics.bands.stepUp.legitCount).toBe(0);
    expect(metrics.bands.stepUp.fraudAmount).toBe(0);
    expect(metrics.bands.stepUp.legitAmount).toBe(0);
  });

  it('review>decline throws via assertValidRule', () => {
    expect(() =>
      assertValidRule({ segmentId: 'global', reviewThreshold: 500, declineThreshold: 400 }),
    ).toThrow(/reviewThreshold/);
  });
});
