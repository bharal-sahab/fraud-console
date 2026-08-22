import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { evaluatePolicy, buildSegmentFromRows } from '../prefix';
import { evaluateNaive } from '../naive';
import { globalRulePolicy } from '../baselines';
import { SCORE_MAX } from '../score';

/** Deterministic LCG for reproducible property tests. */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function randomInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function buildPropertyPopulation(seed: number): {
  segments: ReturnType<typeof buildSegmentFromRows>[];
  transactions: Array<{ score: number; amount: number; isFraud: boolean; segmentId: string }>;
} {
  const rng = createSeededRng(seed);
  const rowCount = 400 + randomInt(rng, 0, 99);
  const segmentIds = ['card_present:mid:grocery:established', 'card_not_present:high:gambling:new'] as const;

  const rowsBySegment: Record<string, { isFraud: boolean; amount: number; score: number }[]> = {
    [segmentIds[0]]: [],
    [segmentIds[1]]: [],
  };

  for (let i = 0; i < rowCount; i += 1) {
    const segmentId = segmentIds[i % 2];
    if (segmentId === undefined) {
      throw new Error('missing segment id');
    }
    rowsBySegment[segmentId].push({
      isFraud: rng() < 0.04,
      amount: Math.round((10 + rng() * 990) * 100) / 100,
      score: randomInt(rng, 0, SCORE_MAX),
    });
  }

  const segments = segmentIds.map((id) => buildSegmentFromRows(id, rowsBySegment[id] ?? []));
  const transactions = segments.flatMap((seg) =>
    (rowsBySegment[seg.id] ?? []).map((row) => ({ ...row, segmentId: seg.id })),
  );

  return { segments, transactions };
}


const THRESHOLD_PAIRS = 1000;

describe('prefix-sum property test', () => {
  it('matches naive full-scan for 1000 random threshold pairs', () => {
    const { segments, transactions } = buildPropertyPopulation(42);
    expect(segments.length).toBeGreaterThanOrEqual(2);
    expect(transactions.length).toBeGreaterThanOrEqual(400);

    const rng = createSeededRng(42 + 999);
    let comparisons = 0;

    for (let i = 0; i < THRESHOLD_PAIRS; i += 1) {
      const decline = randomInt(rng, 0, SCORE_MAX);
      const review = randomInt(rng, 0, decline);
      const policy = globalRulePolicy(`prop-${i}`, review, decline);

      const prefix = evaluatePolicy(segments, policy, DEFAULT_ASSUMPTIONS);
      const naive = evaluateNaive(transactions, policy, DEFAULT_ASSUMPTIONS);

      expect(prefix.netValue).toBeCloseTo(naive.netValue, 9);
      expect(prefix.fraudLoss).toBeCloseTo(naive.fraudLoss, 9);
      expect(prefix.falseDeclineCount).toBe(naive.falseDeclineCount);
      expect(prefix.approvalRate).toBeCloseTo(naive.approvalRate, 9);

      expect(prefix.bands.approve.fraudCount).toBe(naive.bands.approve.fraudCount);
      expect(prefix.bands.approve.legitCount).toBe(naive.bands.approve.legitCount);
      expect(prefix.bands.stepUp.fraudCount).toBe(naive.bands.stepUp.fraudCount);
      expect(prefix.bands.stepUp.legitCount).toBe(naive.bands.stepUp.legitCount);
      expect(prefix.bands.decline.fraudCount).toBe(naive.bands.decline.fraudCount);
      expect(prefix.bands.decline.legitCount).toBe(naive.bands.decline.legitCount);

      comparisons += 1;
    }

    expect(comparisons).toBe(1000);
  });
});
