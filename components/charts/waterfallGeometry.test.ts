import { describe, expect, it } from 'vitest';
import { waterfallBarGeometry } from './waterfallGeometry';

/** Fake linear yScale: larger values map to smaller y (inverted range). */
function fakeYScale(value: number): number {
  return 100 - value;
}

describe('waterfallBarGeometry', () => {
  const sixSteps = [
    { id: 'baseline', value: 1000 },
    { id: 'fraud-avoided', value: 400 },
    { id: 'false-decline', value: -150 },
    { id: 'step-up-ops', value: -50 },
    { id: 'abandonment', value: -30 },
    { id: 'net', value: 1170 },
  ] as const;

  it('anchors first and last bars at zero', () => {
    const bars = waterfallBarGeometry([...sixSteps], fakeYScale);
    const first = bars[0];
    const last = bars[bars.length - 1];
    if (first === undefined || last === undefined) {
      throw new Error('expected first and last bars');
    }

    expect(first.isAbsolute).toBe(true);
    expect(last.isAbsolute).toBe(true);
    expect(first.y).toBe(fakeYScale(Math.max(0, 1000)));
    expect(first.height).toBe(Math.abs(fakeYScale(0) - fakeYScale(1000)));
    expect(last.y).toBe(fakeYScale(Math.max(0, 1170)));
    expect(last.height).toBe(Math.abs(fakeYScale(0) - fakeYScale(1170)));
  });

  it('computes floating positive step geometry', () => {
    const bars = waterfallBarGeometry([...sixSteps], fakeYScale);
    const fraudAvoided = bars[1];
    if (fraudAvoided === undefined) {
      throw new Error('missing fraud avoided bar');
    }

    expect(fraudAvoided.isAbsolute).toBe(false);
    expect(fraudAvoided.sign).toBe('positive');
    expect(fraudAvoided.runningBefore).toBe(1000);
    expect(fraudAvoided.runningAfter).toBe(1400);
    expect(fraudAvoided.y).toBe(fakeYScale(1400));
    expect(fraudAvoided.height).toBe(Math.abs(fakeYScale(1000) - fakeYScale(1400)));
  });

  it('computes floating negative step geometry', () => {
    const bars = waterfallBarGeometry([...sixSteps], fakeYScale);
    const falseDecline = bars[2];
    if (falseDecline === undefined) {
      throw new Error('missing false decline bar');
    }

    expect(falseDecline.isAbsolute).toBe(false);
    expect(falseDecline.sign).toBe('negative');
    expect(falseDecline.runningBefore).toBe(1400);
    expect(falseDecline.runningAfter).toBe(1250);
    expect(falseDecline.y).toBe(fakeYScale(1400));
    expect(falseDecline.height).toBe(Math.abs(fakeYScale(1400) - fakeYScale(1250)));
  });

  it('walks running total through middle steps', () => {
    const bars = waterfallBarGeometry([...sixSteps], fakeYScale);
    const abandonment = bars[4];
    if (abandonment === undefined) {
      throw new Error('missing abandonment bar');
    }
    expect(abandonment.runningAfter).toBe(1170);
  });

  it('adds connectors between consecutive bars', () => {
    const bars = waterfallBarGeometry([...sixSteps], fakeYScale);
    const baseline = bars[0];
    if (baseline === undefined || baseline.connectorToNext === null) {
      throw new Error('expected connector from baseline');
    }
    expect(baseline.connectorToNext.y1).toBe(fakeYScale(1000));
    expect(baseline.connectorToNext.y2).toBe(fakeYScale(1000));
  });
});
