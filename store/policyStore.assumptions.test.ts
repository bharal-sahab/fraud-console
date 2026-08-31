import { describe, expect, it, beforeEach } from 'vitest';
import { buildSegmentFromRows } from '@/lib/engine/prefix';
import { usePolicyStore } from './policyStore';

const SEGMENTS = [
  buildSegmentFromRows('card_present:mid:grocery:established', [
    { isFraud: false, amount: 100, score: 100 },
    { isFraud: false, amount: 50, score: 800 },
    { isFraud: true, amount: 500, score: 900 },
  ]),
];

describe('policyStore assumptions', () => {
  beforeEach(() => {
    usePolicyStore.getState().initializeDataset(SEGMENTS, []);
    usePolicyStore.getState().setReviewThreshold(400);
    usePolicyStore.getState().setDeclineThreshold(700);
  });

  it('changing falseDeclineRelationshipCost updates current netValue', () => {
    const before = usePolicyStore.getState().current?.netValue;
    expect(before).toBeDefined();

    usePolicyStore.getState().setAssumption('falseDeclineRelationshipCost', 16);

    const after = usePolicyStore.getState().current?.netValue;
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('resetAssumptions restores defaults and rebuilds precomputed baselines', () => {
    usePolicyStore.getState().setAssumption('falseDeclineRelationshipCost', 20);
    const changed = usePolicyStore.getState().assumptions.falseDeclineRelationshipCost;
    expect(changed).toBe(20);

    usePolicyStore.getState().resetAssumptions();

    expect(usePolicyStore.getState().assumptions.falseDeclineRelationshipCost).toBe(8);
    expect(usePolicyStore.getState().precomputed).not.toBeNull();
  });
});
