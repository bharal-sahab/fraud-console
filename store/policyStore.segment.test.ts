import { describe, expect, it } from 'vitest';
import { buildSegmentFromRows } from '@/lib/engine/prefix';
import { usePolicyStore } from './policyStore';

const SEGMENT_A = buildSegmentFromRows('card_present:mid:grocery:established', [
  { isFraud: false, amount: 50, score: 800 },
  { isFraud: true, amount: 100, score: 900 },
]);

const SEGMENT_B = buildSegmentFromRows('card_not_present:high:digital_goods:new', [
  { isFraud: false, amount: 100, score: 100 },
  { isFraud: true, amount: 1000, score: 250 },
]);

describe('policyStore segmentation', () => {
  it('applySegmentOptimal persists segmented mode and overrides', () => {
    usePolicyStore.getState().initializeDataset([SEGMENT_A, SEGMENT_B], []);
    usePolicyStore.getState().applySegmentOptimal();

    const state = usePolicyStore.getState();
    expect(state.policyMode).toBe('segmented');
    expect(Object.keys(state.overrides)).toHaveLength(2);
  });

  it('setSegmentThresholds writes an override and switches to segmented', () => {
    usePolicyStore.getState().initializeDataset([SEGMENT_A, SEGMENT_B], []);
    usePolicyStore.getState().setSegmentThresholds(SEGMENT_B.id, 200, 200);

    const state = usePolicyStore.getState();
    expect(state.policyMode).toBe('segmented');
    expect(state.overrides[SEGMENT_B.id]?.declineThreshold).toBe(200);
  });
});
