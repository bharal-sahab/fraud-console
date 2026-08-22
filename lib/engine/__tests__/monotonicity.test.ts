import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { evaluatePolicy, buildSegmentFromRows } from '../prefix';
import { globalRulePolicy } from '../baselines';
import { SCORE_MAX } from '../score';

function buildMonotonicPopulation() {
  const rngSeed = 7;
  let state = rngSeed >>> 0;
  const rng = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };

  const rows = Array.from({ length: 200 }, (_, i) => ({
    isFraud: i % 17 === 0,
    amount: 20 + Math.floor(rng() * 500),
    score: Math.floor(rng() * 1000),
  }));

  return buildSegmentFromRows('card_present:mid:travel:established', rows);
}

describe('monotonicity as decline threshold rises', () => {
  it('keeps fraudLoss non-decreasing and falseDeclineCount non-increasing with review=0', () => {
    const segment = buildMonotonicPopulation();
    let prevFraudLoss = -Infinity;
    let prevFalseDeclines = Infinity;

    for (let decline = 0; decline <= SCORE_MAX; decline += 1) {
      const policy = globalRulePolicy(`mono-${decline}`, 0, decline);
      const metrics = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);

      expect(metrics.fraudLoss).toBeGreaterThanOrEqual(prevFraudLoss - 1e-9);
      expect(metrics.falseDeclineCount).toBeLessThanOrEqual(prevFalseDeclines);

      prevFraudLoss = metrics.fraudLoss;
      prevFalseDeclines = metrics.falseDeclineCount;
    }
  });
});
