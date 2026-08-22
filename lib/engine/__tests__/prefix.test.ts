import { describe, expect, it } from 'vitest';
import { prefixIndex, prefixAt, bandsForRule, segmentTotals } from '../prefix';
import { buildSegmentFromRows } from '../prefix';

const segment = buildSegmentFromRows('test', [
  { isFraud: false, amount: 10, score: 900 },
  { isFraud: true, amount: 20, score: 700 },
  { isFraud: false, amount: 30, score: 500 },
  { isFraud: true, amount: 40, score: 100 },
]);

describe('prefixIndex', () => {
  it('returns last index with score >= threshold on descending scores', () => {
    expect(prefixIndex(segment.scores, 900)).toBe(0);
    expect(prefixIndex(segment.scores, 750)).toBe(0);
    expect(prefixIndex(segment.scores, 700)).toBe(1);
    expect(prefixIndex(segment.scores, 500)).toBe(2);
    expect(prefixIndex(segment.scores, 200)).toBe(2);
    expect(prefixIndex(segment.scores, 100)).toBe(3);
    expect(prefixIndex(segment.scores, 1000)).toBe(-1);
  });
});

describe('bandsForRule', () => {
  it('partitions counts across approve, step-up, and decline', () => {
    const totals = segmentTotals(segment);
    const bands = bandsForRule(segment, 600, 800);
    const sumFraud =
      bands.approve.fraudCount + bands.stepUp.fraudCount + bands.decline.fraudCount;
    const sumLegit =
      bands.approve.legitCount + bands.stepUp.legitCount + bands.decline.legitCount;
    expect(sumFraud).toBe(totals.fraudCount);
    expect(sumLegit).toBe(totals.legitCount);
  });

  it('prefixAt returns zeros when no score meets threshold', () => {
    const at = prefixAt(segment, 1000);
    expect(at.fraudCount).toBe(0);
    expect(at.legitCount).toBe(0);
  });
});
