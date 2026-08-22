import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { globalRulePolicy, singleCutPolicy } from '../baselines';
import { evaluateNaive, segmentsToTransactions } from '../naive';
import { buildSegmentFromRows } from '../prefix';
import type { Policy } from '../policy';
import {
  evaluateSegment,
  segmentationUnlock,
  segmentOptimalCuts,
  segmentOptimalPolicy,
  segmentPolicyRows,
} from '../segments';

const SEGMENT_A = buildSegmentFromRows('card_present:mid:grocery:established', [
  { isFraud: false, amount: 50, score: 800 },
  { isFraud: true, amount: 100, score: 900 },
]);

const SEGMENT_B = buildSegmentFromRows('card_not_present:high:digital_goods:new', [
  { isFraud: false, amount: 100, score: 100 },
  { isFraud: true, amount: 1000, score: 250 },
]);

const TWO_SEGMENTS = [SEGMENT_A, SEGMENT_B] as const;

function policyWithOverride(
  review: number,
  decline: number,
  segmentId: string,
  overrideReview: number,
  overrideDecline: number,
): Policy {
  return {
    name: 'override-fixture',
    rules: [
      { segmentId: 'global', reviewThreshold: review, declineThreshold: decline },
      {
        segmentId,
        reviewThreshold: overrideReview,
        declineThreshold: overrideDecline,
      },
    ],
  };
}

describe('segments engine', () => {
  it('global rule vs segment override changes net value and matches naive', () => {
    const globalOnly = globalRulePolicy('global', 500, 500);
    const withOverride = policyWithOverride(500, 500, SEGMENT_B.id, 200, 200);

    const prefixGlobal = evaluateSegment(SEGMENT_A, globalOnly).netValue +
      evaluateSegment(SEGMENT_B, globalOnly).netValue;
    const prefixOverride =
      evaluateSegment(SEGMENT_A, withOverride).netValue +
      evaluateSegment(SEGMENT_B, withOverride).netValue;

    expect(prefixOverride).not.toBe(prefixGlobal);

    const transactions = segmentsToTransactions([...TWO_SEGMENTS]);
    const naiveGlobal = evaluateNaive(transactions, globalOnly, DEFAULT_ASSUMPTIONS).netValue;
    const naiveOverride = evaluateNaive(transactions, withOverride, DEFAULT_ASSUMPTIONS).netValue;

    expect(prefixGlobal).toBeCloseTo(naiveGlobal, 9);
    expect(prefixOverride).toBeCloseTo(naiveOverride, 9);
    expect(prefixOverride).not.toBeCloseTo(prefixGlobal, 9);
  });

  it('segmentation unlock delta is non-zero and equals per-segment contributions', () => {
    const unlock = segmentationUnlock([...TWO_SEGMENTS], DEFAULT_ASSUMPTIONS);

    expect(unlock.delta).not.toBe(0);
    expect(unlock.delta).toBeCloseTo(
      unlock.segmented.netValue - unlock.uniform.metrics.netValue,
      9,
    );

    const contributionSum = Object.values(unlock.perSegment).reduce(
      (sum, entry) => sum + entry.contribution,
      0,
    );
    expect(unlock.delta).toBeCloseTo(contributionSum, 9);

    for (const segment of TWO_SEGMENTS) {
      const entry = unlock.perSegment[segment.id];
      expect(entry).toBeDefined();
      if (entry === undefined) {
        throw new Error('missing per-segment entry');
      }

      const cut = segmentOptimalCuts([segment])[0];
      if (cut === undefined) {
        throw new Error('missing cut');
      }
      expect(entry.localOptNetValue).toBeCloseTo(
        evaluateSegment(segment, singleCutPolicy(cut.threshold)).netValue,
        9,
      );
      expect(entry.globalOptNetValue).toBeCloseTo(
        evaluateSegment(segment, unlock.uniform.policy).netValue,
        9,
      );
      expect(entry.contribution).toBeCloseTo(
        entry.localOptNetValue - entry.globalOptNetValue,
        9,
      );
    }
  });

  it('segmentOptimalPolicy builds one rule per segment id', () => {
    const cuts = segmentOptimalCuts([...TWO_SEGMENTS]);
    const policy = segmentOptimalPolicy(cuts);
    expect(policy.rules).toHaveLength(2);
    expect(policy.rules.every((rule) => rule.reviewThreshold === rule.declineThreshold)).toBe(true);
  });

  it('segmentPolicyRows exposes resolved thresholds and metrics', () => {
    const policy = policyWithOverride(400, 700, SEGMENT_B.id, 300, 600);
    const rows = segmentPolicyRows([...TWO_SEGMENTS], policy);
    expect(rows).toHaveLength(2);

    const segmentBRow = rows.find((row) => row.id === SEGMENT_B.id);
    expect(segmentBRow?.reviewThreshold).toBe(300);
    expect(segmentBRow?.declineThreshold).toBe(600);
    expect(segmentBRow?.n).toBe(2);
  });
});
