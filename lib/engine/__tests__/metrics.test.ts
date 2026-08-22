import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { computeWaterfall, metricDelta } from '../metrics';
import { evaluateNoControls } from '../baselines';
import { evaluatePolicy, buildSegmentFromRows } from '../prefix';
import { globalRulePolicy } from '../baselines';

const segments = [
  buildSegmentFromRows('card_present:mid:grocery:established', [
    { isFraud: false, amount: 100, score: 100 },
    { isFraud: true, amount: 500, score: 900 },
    { isFraud: false, amount: 40, score: 600 },
  ]),
];

describe('metrics helpers', () => {
  it('computeWaterfall reconciles to net policy value', () => {
    const noControls = evaluateNoControls(segments, DEFAULT_ASSUMPTIONS);
    const current = evaluatePolicy(segments, globalRulePolicy('p', 200, 800), DEFAULT_ASSUMPTIONS);
    const steps = computeWaterfall(noControls.netValue, current);
    const last = steps[steps.length - 1];
    if (last === undefined) {
      throw new Error('missing last step');
    }
    expect(last.runningTotal).toBeCloseTo(current.netValue, 8);
  });

  it('metricDelta subtracts baseline from current', () => {
    const a = evaluatePolicy(segments, globalRulePolicy('a', 0, 999), DEFAULT_ASSUMPTIONS);
    const b = evaluatePolicy(segments, globalRulePolicy('b', 0, 0), DEFAULT_ASSUMPTIONS);
    const delta = metricDelta(a, b);
    expect(delta.falseDeclineCount).toBe(a.falseDeclineCount - b.falseDeclineCount);
  });
});
