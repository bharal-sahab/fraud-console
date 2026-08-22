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

const ledgerFixtureRows = [
  { isFraud: false, amount: 100, score: 100 },
  { isFraud: false, amount: 200, score: 200 },
  { isFraud: false, amount: 80, score: 400 },
  { isFraud: false, amount: 40, score: 500 },
  { isFraud: false, amount: 50, score: 800 },
  { isFraud: false, amount: 30, score: 900 },
  { isFraud: true, amount: 1000, score: 50 },
  { isFraud: true, amount: 15, score: 450 },
  { isFraud: true, amount: 500, score: 750 },
  { isFraud: true, amount: 2000, score: 999 },
];

const ledgerSegment = buildSegmentFromRows('fixture', ledgerFixtureRows);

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

  it('computeWaterfall last step equals walked running total, not an assignment overwrite', () => {
    const noControls = evaluateNoControls([ledgerSegment], DEFAULT_ASSUMPTIONS);
    const current = evaluatePolicy(
      [ledgerSegment],
      globalRulePolicy('fixture', 300, 700),
      DEFAULT_ASSUMPTIONS,
    );
    const steps = computeWaterfall(noControls.netValue, current);

    let walked = noControls.netValue;
    for (let index = 1; index < steps.length - 1; index += 1) {
      const step = steps[index];
      if (step === undefined) {
        throw new Error('missing middle step');
      }
      walked += step.value;
    }

    const last = steps[steps.length - 1];
    if (last === undefined) {
      throw new Error('missing last step');
    }

    expect(walked).toBeCloseTo(current.netValue, 8);
    expect(last.runningTotal).toBeCloseTo(walked, 8);
    expect(last.runningTotal).toBeCloseTo(current.netValue, 8);
    expect(last.value).toBeCloseTo(walked, 8);
  });

  it('metricDelta subtracts baseline from current', () => {
    const a = evaluatePolicy(segments, globalRulePolicy('a', 0, 999), DEFAULT_ASSUMPTIONS);
    const b = evaluatePolicy(segments, globalRulePolicy('b', 0, 0), DEFAULT_ASSUMPTIONS);
    const delta = metricDelta(a, b);
    expect(delta.falseDeclineCount).toBe(a.falseDeclineCount - b.falseDeclineCount);
  });
});
