import { describe, expect, it } from 'vitest';
import { buildSegmentFromRows } from '../prefix';
import { evaluateNaive, segmentsToTransactions, populationTotals } from '../naive';
import { globalRulePolicy } from '../baselines';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { evaluatePolicy } from '../prefix';

describe('naive helpers', () => {
  it('segmentsToTransactions round-trips prefix evaluation', () => {
    const segment = buildSegmentFromRows('card_present:high:gambling:new', [
      { isFraud: false, amount: 25, score: 300 },
      { isFraud: true, amount: 1000, score: 900 },
      { isFraud: false, amount: 10, score: 850 },
    ]);
    const txns = segmentsToTransactions([segment]);
    expect(txns).toHaveLength(3);

    const policy = globalRulePolicy('roundtrip', 400, 800);
    const prefix = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    const naive = evaluateNaive(txns, policy, DEFAULT_ASSUMPTIONS);
    expect(prefix.netValue).toBeCloseTo(naive.netValue, 10);
  });

  it('populationTotals sums all segments', () => {
    const segments = [
      buildSegmentFromRows('a', [{ isFraud: true, amount: 10, score: 1 }]),
      buildSegmentFromRows('b', [{ isFraud: false, amount: 20, score: 2 }]),
    ];
    const totals = populationTotals(segments);
    expect(totals.fraudCount).toBe(1);
    expect(totals.legitCount).toBe(1);
    expect(totals.fraudAmount).toBe(10);
    expect(totals.legitAmount).toBe(20);
  });
});
