'use client';

import { DEFAULT_ASSUMPTIONS, type Assumptions } from '@/lib/engine/assumptions';
import { type AssumptionKey, usePolicyStore } from '@/store/policyStore';

type AssumptionMeta = {
  key: AssumptionKey;
  label: string;
  unit: string;
  step: number;
};

const ASSUMPTION_ROWS: AssumptionMeta[] = [
  {
    key: 'interchangeRate',
    label: 'Interchange rate',
    unit: 'fraction of amount',
    step: 0.001,
  },
  {
    key: 'disputeOpsCost',
    label: 'Dispute ops cost',
    unit: 'USD per case',
    step: 1,
  },
  {
    key: 'falseDeclineRelationshipCost',
    label: 'What one wrongly declined customer costs us',
    unit: 'USD per event',
    step: 1,
  },
  {
    key: 'abandonmentRelationshipCost',
    label: 'Abandonment relationship cost',
    unit: 'USD per event',
    step: 0.5,
  },
  {
    key: 'stepUpOpsCost',
    label: 'Step-up ops cost',
    unit: 'USD per challenge',
    step: 0.05,
  },
  {
    key: 'stepUpCompletionLegit',
    label: 'Step-up completion (genuine)',
    unit: 'fraction',
    step: 0.01,
  },
  {
    key: 'stepUpCompletionFraud',
    label: 'Step-up completion (fraud)',
    unit: 'fraction',
    step: 0.01,
  },
];

function formatAssumptionValue(key: AssumptionKey, value: number): string {
  if (key === 'interchangeRate' || key === 'stepUpCompletionLegit' || key === 'stepUpCompletionFraud') {
    return value.toFixed(3);
  }
  return value.toFixed(2);
}

function AssumptionRow({
  meta,
  value,
  onChange,
  onReset,
}: {
  meta: AssumptionMeta;
  value: number;
  onChange: (value: number) => void;
  onReset: () => void;
}) {
  const defaultValue = DEFAULT_ASSUMPTIONS[meta.key];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_88px_72px_56px] items-center gap-2 border-b border-hairline py-1.5">
      <div>
        <p className="text-12 text-text-primary">{meta.label}</p>
        <p className="text-11 text-text-muted">{meta.unit}</p>
      </div>
      <input
        type="number"
        min={0}
        step={meta.step}
        value={value}
        onChange={(event) => {
          const parsed = Number.parseFloat(event.target.value);
          if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        className="w-full border border-hairline bg-surface-raised px-2 py-1 font-mono text-12 tabular-nums text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent"
        aria-label={meta.label}
      />
      <span className="font-mono text-11 tabular-nums text-text-muted">
        Default {formatAssumptionValue(meta.key, defaultValue)}
      </span>
      <button
        type="button"
        onClick={onReset}
        className="border border-hairline px-2 py-1 text-11 text-text-primary hover:bg-surface-raised focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
        aria-label={`Reset ${meta.label}`}
      >
        Reset
      </button>
    </div>
  );
}

export function AssumptionsPanel() {
  const assumptions = usePolicyStore((state) => state.assumptions);
  const setAssumption = usePolicyStore((state) => state.setAssumption);
  const resetAssumption = usePolicyStore((state) => state.resetAssumption);
  const resetAssumptions = usePolicyStore((state) => state.resetAssumptions);

  return (
    <div className="flex flex-col gap-2">
      <p className="text-11 uppercase tracking-[0.08em] text-text-muted">Assumptions</p>
      <p className="text-11 text-text-muted">
        Modelled assumptions, not measured values. Changing any constant recomputes policy economics
        live.
      </p>
      <div>
        {ASSUMPTION_ROWS.map((meta) => (
          <AssumptionRow
            key={meta.key}
            meta={meta}
            value={assumptions[meta.key]}
            onChange={(value) => setAssumption(meta.key, value)}
            onReset={() => resetAssumption(meta.key)}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={resetAssumptions}
        className="self-start border border-hairline px-2 py-1 text-12 text-text-primary hover:bg-surface-raised focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
      >
        Reset all
      </button>
    </div>
  );
}

export { ASSUMPTION_ROWS };
export type { Assumptions };
