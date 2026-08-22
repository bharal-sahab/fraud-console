import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  appendScenario,
  loadScenarios,
  saveScenarios,
  SCENARIO_STORAGE_KEY,
  type SavedScenario,
} from '@/store/scenarioStorage';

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

const baseScenario: SavedScenario = {
  id: 'scenario-1',
  name: 'Conservative',
  savedAt: '2026-01-01T00:00:00.000Z',
  policyName: 'Conservative',
  reviewThreshold: 300,
  declineThreshold: 700,
  overrides: {},
  policyMode: 'uniform',
};

describe('scenarioStorage', () => {
  let storage: Storage;

  beforeEach(() => {
    storage = createMemoryStorage();
  });

  it('save then load round-trips scenarios', () => {
    saveScenarios([baseScenario], storage);
    expect(loadScenarios(storage)).toEqual([baseScenario]);
    expect(storage.getItem(SCENARIO_STORAGE_KEY)).toContain('Conservative');
  });

  it('appendScenario replaces by id', () => {
    appendScenario(baseScenario, storage);
    const updated = { ...baseScenario, name: 'Updated conservative' };
    appendScenario(updated, storage);
    expect(loadScenarios(storage)).toEqual([updated]);
  });

  it('throws a named quota error', () => {
    const choked = createMemoryStorage();
    choked.setItem = vi.fn(() => {
      const error = new DOMException('quota', 'QuotaExceededError');
      throw error;
    });

    expect(() => saveScenarios([baseScenario], choked)).toThrow(
      'Scenario storage quota exceeded',
    );
  });
});
