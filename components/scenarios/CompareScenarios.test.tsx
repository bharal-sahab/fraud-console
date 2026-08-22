import { describe, expect, it, beforeEach } from 'vitest';
import { metricDelta } from '@/lib/engine/metrics';
import { buildSegmentFromRows } from '@/lib/engine/prefix';
import { buildPolicyFromState } from '@/store/policyStore';
import { DEFAULT_ASSUMPTIONS } from '@/lib/engine/assumptions';
import { evaluatePolicy } from '@/lib/engine/prefix';
import { appendScenario, loadScenarios, type SavedScenario } from '@/store/scenarioStorage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

const SEGMENTS = [
  buildSegmentFromRows('card_present:mid:grocery:established', [
    { isFraud: false, amount: 100, score: 100 },
    { isFraud: true, amount: 500, score: 900 },
  ]),
];

function evaluateSavedScenario(scenario: SavedScenario) {
  const policy = buildPolicyFromState(
    scenario.policyName,
    scenario.reviewThreshold,
    scenario.declineThreshold,
    scenario.policyMode,
    scenario.overrides,
  );
  return evaluatePolicy(SEGMENTS, policy, DEFAULT_ASSUMPTIONS);
}

describe('scenario compare metrics', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
  });

  it('compare delta equals metricDelta of evaluated policies', () => {
    const scenarioA: SavedScenario = {
      id: 'a',
      name: 'A',
      savedAt: '2026-01-01T00:00:00.000Z',
      policyName: 'A',
      reviewThreshold: 400,
      declineThreshold: 700,
      overrides: {},
      policyMode: 'uniform',
    };
    const scenarioB: SavedScenario = {
      id: 'b',
      name: 'B',
      savedAt: '2026-01-02T00:00:00.000Z',
      policyName: 'B',
      reviewThreshold: 200,
      declineThreshold: 500,
      overrides: {},
      policyMode: 'uniform',
    };

    appendScenario(scenarioA, storage);
    appendScenario(scenarioB, storage);
    const loaded = loadScenarios(storage);
    expect(loaded).toHaveLength(2);

    const left = evaluateSavedScenario(scenarioA);
    const right = evaluateSavedScenario(scenarioB);
    const delta = metricDelta(right, left);

    expect(delta.netValue).toBe(right.netValue - left.netValue);
    expect(delta.fraudLoss).toBe(right.fraudLoss - left.fraudLoss);
    expect(delta.approvalRate).toBeCloseTo(right.approvalRate - left.approvalRate, 9);
  });
});
