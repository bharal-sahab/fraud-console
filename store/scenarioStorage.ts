import type { PolicyMode, SegmentThresholdOverride } from '@/store/policyStore';

export const SCENARIO_STORAGE_KEY = 'fraud-console.scenarios.v1';

export type SavedScenario = {
  id: string;
  name: string;
  savedAt: string;
  policyName: string;
  reviewThreshold: number;
  declineThreshold: number;
  overrides: Record<string, SegmentThresholdOverride>;
  policyMode: PolicyMode;
};

export class ScenarioStorageError extends Error {
  readonly code: 'quota_exceeded' | 'unavailable';

  constructor(code: 'quota_exceeded' | 'unavailable', message: string) {
    super(message);
    this.name = 'ScenarioStorageError';
    this.code = code;
  }
}

function parseScenarios(raw: string): SavedScenario[] {
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    return [];
  }

  const scenarios: SavedScenario[] = [];
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (
      typeof record.id !== 'string' ||
      typeof record.name !== 'string' ||
      typeof record.savedAt !== 'string' ||
      typeof record.reviewThreshold !== 'number' ||
      typeof record.declineThreshold !== 'number' ||
      typeof record.policyMode !== 'string' ||
      (record.policyMode !== 'uniform' && record.policyMode !== 'segmented')
    ) {
      continue;
    }

    const policyName =
      typeof record.policyName === 'string' ? record.policyName : record.name;

    const overrides: Record<string, SegmentThresholdOverride> = {};
    if (typeof record.overrides === 'object' && record.overrides !== null) {
      for (const [segmentId, value] of Object.entries(record.overrides)) {
        if (typeof value !== 'object' || value === null) {
          continue;
        }
        const thresholds = value as Record<string, unknown>;
        if (
          typeof thresholds.reviewThreshold === 'number' &&
          typeof thresholds.declineThreshold === 'number'
        ) {
          overrides[segmentId] = {
            reviewThreshold: thresholds.reviewThreshold,
            declineThreshold: thresholds.declineThreshold,
          };
        }
      }
    }

    scenarios.push({
      id: record.id,
      name: record.name,
      savedAt: record.savedAt,
      policyName,
      reviewThreshold: record.reviewThreshold,
      declineThreshold: record.declineThreshold,
      overrides,
      policyMode: record.policyMode,
    });
  }

  return scenarios;
}

export function loadScenarios(storage: Storage = localStorage): SavedScenario[] {
  try {
    const raw = storage.getItem(SCENARIO_STORAGE_KEY);
    if (raw === null) {
      return [];
    }
    return parseScenarios(raw);
  } catch {
    return [];
  }
}

export function saveScenarios(
  scenarios: SavedScenario[],
  storage: Storage = localStorage,
): void {
  try {
    storage.setItem(SCENARIO_STORAGE_KEY, JSON.stringify(scenarios));
  } catch (error) {
    if (
      error instanceof DOMException &&
      (error.name === 'QuotaExceededError' || error.code === 22)
    ) {
      throw new ScenarioStorageError(
        'quota_exceeded',
        'Scenario storage quota exceeded. Delete saved scenarios and try again.',
      );
    }
    throw new ScenarioStorageError(
      'unavailable',
      'Scenario storage is unavailable in this browser.',
    );
  }
}

export function appendScenario(
  scenario: SavedScenario,
  storage: Storage = localStorage,
): SavedScenario[] {
  const existing = loadScenarios(storage);
  const next = [...existing.filter((item) => item.id !== scenario.id), scenario];
  saveScenarios(next, storage);
  return next;
}

export function createScenarioId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `scenario-${Date.now()}`;
}
