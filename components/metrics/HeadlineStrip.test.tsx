import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '@/lib/engine/assumptions';
import { globalRulePolicy } from '@/lib/engine/baselines';
import { computeMetrics } from '@/lib/engine/metrics';
import { evaluatePolicy, buildSegmentFromRows } from '@/lib/engine/prefix';
import { HeadlineStrip } from './HeadlineStrip';

const FIXTURE_ROWS = [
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
] as const;

describe('HeadlineStrip', () => {
  it('renders engine net value -1038.45 without inventing economics', () => {
    const segment = buildSegmentFromRows('fixture', [...FIXTURE_ROWS]);
    const policy = globalRulePolicy('fixture', 300, 700);
    const metrics = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    expect(metrics.netValue).toBeCloseTo(-1038.45, 8);

    const zeroBaseline = computeMetrics(
      {
        approve: { fraudCount: 0, legitCount: 0, fraudAmount: 0, legitAmount: 0 },
        stepUp: { fraudCount: 0, legitCount: 0, fraudAmount: 0, legitAmount: 0 },
        decline: { fraudCount: 0, legitCount: 0, fraudAmount: 0, legitAmount: 0 },
      },
      DEFAULT_ASSUMPTIONS,
    );

    render(
      <HeadlineStrip
        metrics={metrics}
        delta={{
          netValue: metrics.netValue - zeroBaseline.netValue,
          fraudLoss: metrics.fraudLoss - zeroBaseline.fraudLoss,
          fraudLossBps: metrics.fraudLossBps - zeroBaseline.fraudLossBps,
          falseDeclineCost: metrics.falseDeclineCost - zeroBaseline.falseDeclineCost,
          falseDeclineCount: metrics.falseDeclineCount - zeroBaseline.falseDeclineCount,
          approvalRate: metrics.approvalRate - zeroBaseline.approvalRate,
          confrontation: metrics.confrontation - zeroBaseline.confrontation,
        }}
      />,
    );

    expect(screen.getByText('-$1,038.45')).toBeTruthy();
  });
});
