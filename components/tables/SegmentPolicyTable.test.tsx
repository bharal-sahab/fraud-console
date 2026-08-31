import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { metricDelta } from '@/lib/engine/metrics';
import { evaluatePolicy } from '@/lib/engine/prefix';
import { DEFAULT_ASSUMPTIONS } from '@/lib/engine/assumptions';
import type { Policy } from '@/lib/engine/policy';

const setSegmentThresholds = vi.fn();
const setPolicyMode = vi.fn();
const applySegmentOptimal = vi.fn();

vi.mock('@/store/policyStore', () => ({
  usePolicyStore: (selector: (state: {
    setSegmentThresholds: typeof setSegmentThresholds;
    setPolicyMode: typeof setPolicyMode;
    applySegmentOptimal: typeof applySegmentOptimal;
  }) => unknown) =>
    selector({
      setSegmentThresholds,
      setPolicyMode,
      applySegmentOptimal,
    }),
}));

import { SegmentPolicyTable } from '@/components/tables/SegmentPolicyTable';
import type { SegmentPolicyRow } from '@/lib/engine/segments';
import { segmentationUnlock } from '@/lib/engine/segments';
import { buildSegmentFromRows } from '@/lib/engine/prefix';
import { globalRulePolicy } from '@/lib/engine/baselines';

const SEGMENT = buildSegmentFromRows('card_present:mid:grocery:established', [
  { isFraud: false, amount: 100, score: 100 },
  { isFraud: true, amount: 500, score: 900 },
]);

const ROWS: SegmentPolicyRow[] = [
  {
    id: SEGMENT.id,
    n: SEGMENT.n,
    fraudRate: 0.5,
    reviewThreshold: 400,
    declineThreshold: 700,
    netValue: -100,
    confrontation: 1,
  },
];

const unlock = segmentationUnlock([SEGMENT]);

const segmentedPolicy: Policy = {
  name: 'segmented',
  rules: [
    { segmentId: 'global', reviewThreshold: 400, declineThreshold: 700 },
    { segmentId: SEGMENT.id, reviewThreshold: 400, declineThreshold: 650 },
  ],
};
const uniformPolicy = globalRulePolicy('uniform', 400, 700);

describe('SegmentPolicyTable', () => {
  it('changing decline input calls setSegmentThresholds', () => {
    setSegmentThresholds.mockClear();

    render(
      <SegmentPolicyTable
        rows={ROWS}
        policyMode="segmented"
        reviewThreshold={400}
        declineThreshold={700}
        segmentationUnlock={unlock}
        uniformAtSlidersDelta={metricDelta(
          evaluatePolicy([SEGMENT], segmentedPolicy, DEFAULT_ASSUMPTIONS),
          evaluatePolicy([SEGMENT], uniformPolicy, DEFAULT_ASSUMPTIONS),
        )}
      />,
    );

    const declineInput = screen.getByLabelText(
      'Decline above, Card present, Mid amount, Grocery, Established account',
    );
    fireEvent.change(declineInput, { target: { value: '650' } });
    fireEvent.blur(declineInput);

    expect(setSegmentThresholds).toHaveBeenCalledWith(SEGMENT.id, 400, 650);
  });
});
