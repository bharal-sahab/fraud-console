import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { evaluateNoControls } from '../baselines';
import { noControlsExpectedNetValue } from '../metrics';
import { buildSegmentFromRows } from '../prefix';
import { populationTotals } from '../naive';

const segmentA = buildSegmentFromRows('card_present:low:fuel:new', [
  { isFraud: false, amount: 100, score: 100 },
  { isFraud: true, amount: 500, score: 800 },
]);

const segmentB = buildSegmentFromRows('card_not_present:high:digital_goods:established', [
  { isFraud: false, amount: 75.5, score: 250 },
  { isFraud: false, amount: 120, score: 600 },
  { isFraud: true, amount: 30, score: 50 },
]);

describe('no-controls baseline', () => {
  it('netValue equals interchange on legit minus fraud minus dispute costs', () => {
    const segments = [segmentA, segmentB];
    const metrics = evaluateNoControls(segments, DEFAULT_ASSUMPTIONS);
    const totals = populationTotals(segments);

    const expected = noControlsExpectedNetValue(
      totals.legitAmount,
      totals.fraudAmount,
      totals.fraudCount,
      DEFAULT_ASSUMPTIONS,
    );

    expect(metrics.netValue).toBeCloseTo(expected, 10);
    expect(metrics.bands.approve.fraudCount + metrics.bands.approve.legitCount).toBe(
      totals.fraudCount + totals.legitCount,
    );
    expect(metrics.bands.stepUp.fraudCount + metrics.bands.stepUp.legitCount).toBe(0);
    expect(metrics.bands.decline.fraudCount + metrics.bands.decline.legitCount).toBe(0);
  });
});
