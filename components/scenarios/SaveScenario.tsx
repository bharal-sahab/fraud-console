'use client';

import { useState } from 'react';
import {
  appendScenario,
  createScenarioId,
  ScenarioStorageError,
  type SavedScenario,
} from '@/store/scenarioStorage';
import { usePolicyStore } from '@/store/policyStore';

type SaveScenarioProps = {
  onSaved?: (scenarios: SavedScenario[]) => void;
};

export function SaveScenario({ onSaved }: SaveScenarioProps) {
  const policyName = usePolicyStore((state) => state.policyName);
  const reviewThreshold = usePolicyStore((state) => state.reviewThreshold);
  const declineThreshold = usePolicyStore((state) => state.declineThreshold);
  const policyMode = usePolicyStore((state) => state.policyMode);
  const overrides = usePolicyStore((state) => state.overrides);

  const [draftName, setDraftName] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const handleSave = () => {
    const name = draftName.trim() || policyName.trim() || 'Saved policy';
    const scenario: SavedScenario = {
      id: createScenarioId(),
      name,
      savedAt: new Date().toISOString(),
      policyName,
      reviewThreshold,
      declineThreshold,
      overrides,
      policyMode,
    };

    try {
      const scenarios = appendScenario(scenario);
      setMessage(`Saved "${name}".`);
      setDraftName('');
      onSaved?.(scenarios);
    } catch (error) {
      if (error instanceof ScenarioStorageError) {
        setMessage(error.message);
        return;
      }
      setMessage('Could not save scenario. Try again.');
    }
  };

  return (
    <div className="flex items-center gap-2">
      <label className="sr-only" htmlFor="scenario-name">
        Scenario name
      </label>
      <input
        id="scenario-name"
        type="text"
        value={draftName}
        onChange={(event) => setDraftName(event.target.value)}
        placeholder="Scenario name"
        className="w-36 border border-hairline bg-surface-raised px-2 py-1 text-12 text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent"
      />
      <button
        type="button"
        onClick={handleSave}
        className="border border-hairline bg-surface-raised px-2 py-1 text-12 text-text-primary hover:bg-surface focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
      >
        Save scenario
      </button>
      {message !== null ? (
        <span className="text-12 text-text-muted" role="status">
          {message}
        </span>
      ) : null}
    </div>
  );
}
