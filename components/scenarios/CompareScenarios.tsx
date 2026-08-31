'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Assumptions } from '@/lib/engine/assumptions';
import { metricDelta, type PolicyMetrics } from '@/lib/engine/metrics';
import { evaluatePolicy, type SegmentData } from '@/lib/engine/prefix';
import { formatCurrencyFull, formatCurrencyHeadline } from '@/lib/format/currency';
import {
  deltaDirection,
  formatBps,
  formatConfrontation,
  formatCount,
  formatPercent,
  formatPercentDelta,
} from '@/lib/format/number';
import { buildPolicyFromState } from '@/store/policyStore';
import { loadScenarios, type SavedScenario } from '@/store/scenarioStorage';
import { usePolicyStore } from '@/store/policyStore';

type CompareScenariosProps = {
  scenarios?: SavedScenario[];
  onScenariosChange?: (scenarios: SavedScenario[]) => void;
};

type CompareRow = {
  label: string;
  left: string;
  right: string;
  deltaText: string;
  deltaDirection: 'up' | 'down' | 'flat';
  higherIsBetter: boolean;
};

function evaluateScenario(
  segments: SegmentData[],
  scenario: SavedScenario,
  assumptions: Assumptions,
): PolicyMetrics {
  const policy = buildPolicyFromState(
    scenario.policyName,
    scenario.reviewThreshold,
    scenario.declineThreshold,
    scenario.policyMode,
    scenario.overrides,
  );
  return evaluatePolicy(segments, policy, assumptions);
}

function formatSignedCurrencyDelta(value: number): string {
  const direction = deltaDirection(value);
  if (direction === 'flat') {
    return '$0.00';
  }
  const glyph = direction === 'up' ? '▲' : '▼';
  return `${glyph} ${formatCurrencyFull(Math.abs(value))}`;
}

function buildCompareRows(left: PolicyMetrics, right: PolicyMetrics): CompareRow[] {
  const delta = metricDelta(right, left);

  return [
    {
      label: 'Net policy value',
      left: formatCurrencyHeadline(left.netValue),
      right: formatCurrencyHeadline(right.netValue),
      deltaText: formatSignedCurrencyDelta(delta.netValue),
      deltaDirection: deltaDirection(delta.netValue),
      higherIsBetter: true,
    },
    {
      label: 'Fraud loss',
      left: formatCurrencyHeadline(left.fraudLoss),
      right: formatCurrencyHeadline(right.fraudLoss),
      deltaText: formatSignedCurrencyDelta(delta.fraudLoss),
      deltaDirection: deltaDirection(-delta.fraudLoss),
      higherIsBetter: false,
    },
    {
      label: 'Fraud loss (bps)',
      left: formatBps(left.fraudLossBps),
      right: formatBps(right.fraudLossBps),
      deltaText: `${delta.fraudLossBps >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(delta.fraudLossBps))} bps`,
      deltaDirection: deltaDirection(-delta.fraudLossBps),
      higherIsBetter: false,
    },
    {
      label: 'False decline cost',
      left: formatCurrencyHeadline(Math.abs(left.falseDeclineCost)),
      right: formatCurrencyHeadline(Math.abs(right.falseDeclineCost)),
      deltaText: formatSignedCurrencyDelta(delta.falseDeclineCost),
      deltaDirection: deltaDirection(-delta.falseDeclineCost),
      higherIsBetter: false,
    },
    {
      label: 'False decline count',
      left: formatCount(left.falseDeclineCount),
      right: formatCount(right.falseDeclineCount),
      deltaText: `${delta.falseDeclineCount >= 0 ? '▲' : '▼'} ${formatCount(Math.abs(delta.falseDeclineCount))}`,
      deltaDirection: deltaDirection(-delta.falseDeclineCount),
      higherIsBetter: false,
    },
    {
      label: 'Approval rate',
      left: formatPercent(left.approvalRate),
      right: formatPercent(right.approvalRate),
      deltaText: formatPercentDelta(delta.approvalRate),
      deltaDirection: deltaDirection(delta.approvalRate),
      higherIsBetter: true,
    },
    {
      label: 'Confrontation',
      left: formatConfrontation(left.confrontation),
      right: formatConfrontation(right.confrontation),
      deltaText: `${formatConfrontation(Math.abs(delta.confrontation))} Δ`,
      deltaDirection: deltaDirection(-delta.confrontation),
      higherIsBetter: false,
    },
  ];
}

function deltaClass(direction: CompareRow['deltaDirection'], higherIsBetter: boolean): string {
  if (direction === 'flat') {
    return 'text-text-muted';
  }
  const positive = direction === 'up';
  const good = higherIsBetter ? positive : !positive;
  return good ? 'text-positive' : 'text-negative';
}

export function CompareScenarios({ scenarios: scenariosProp, onScenariosChange }: CompareScenariosProps) {
  const segments = usePolicyStore((state) => state.segments);
  const assumptions = usePolicyStore((state) => state.assumptions);
  const [open, setOpen] = useState(false);
  const [leftId, setLeftId] = useState('');
  const [rightId, setRightId] = useState('');
  const [localScenarios, setLocalScenarios] = useState<SavedScenario[]>(() => loadScenarios());

  const scenarios = scenariosProp ?? localScenarios;

  const refreshScenarios = () => {
    const loaded = loadScenarios();
    setLocalScenarios(loaded);
    onScenariosChange?.(loaded);
  };

  const comparison = useMemo(() => {
    if (segments === null || leftId === '' || rightId === '' || leftId === rightId) {
      return null;
    }
    const leftScenario = scenarios.find((scenario) => scenario.id === leftId);
    const rightScenario = scenarios.find((scenario) => scenario.id === rightId);
    if (leftScenario === undefined || rightScenario === undefined) {
      return null;
    }

    const leftMetrics = evaluateScenario(segments, leftScenario, assumptions);
    const rightMetrics = evaluateScenario(segments, rightScenario, assumptions);
    return {
      leftScenario,
      rightScenario,
      rows: buildCompareRows(leftMetrics, rightMetrics),
    };
  }, [segments, assumptions, leftId, rightId, scenarios]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="compare-scenarios-panel"
        onClick={() => {
          refreshScenarios();
          setOpen((previous) => !previous);
        }}
        className="border border-hairline bg-surface-raised px-2 py-1 text-12 text-text-primary hover:bg-surface focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
      >
        Compare
      </button>

      {open ? (
        <div
          id="compare-scenarios-panel"
          role="dialog"
          aria-label="Compare saved scenarios"
          className="absolute right-0 top-full z-20 mt-1 w-[640px] max-w-[min(640px,calc(100vw-2rem))] border border-hairline bg-surface-raised p-3 shadow-none max-[1279px]:left-0 max-[1279px]:right-auto"
        >
          {scenarios.length < 2 ? (
            <p className="text-12 text-text-muted" role="status">
              Save at least two scenarios to compare policies side by side.
            </p>
          ) : (
            <>
              <div className="mb-3 grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-12 text-text-muted">
                  Scenario A
                  <select
                    value={leftId}
                    onChange={(event) => setLeftId(event.target.value)}
                    className="border border-hairline bg-surface px-2 py-1 font-mono text-12 text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent"
                  >
                    <option value="">Select…</option>
                    {scenarios.map((scenario) => (
                      <option key={scenario.id} value={scenario.id}>
                        {scenario.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-12 text-text-muted">
                  Scenario B
                  <select
                    value={rightId}
                    onChange={(event) => setRightId(event.target.value)}
                    className="border border-hairline bg-surface px-2 py-1 font-mono text-12 text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent"
                  >
                    <option value="">Select…</option>
                    {scenarios.map((scenario) => (
                      <option key={scenario.id} value={scenario.id}>
                        {scenario.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {comparison === null ? (
                <p className="text-12 text-text-muted">Pick two different scenarios.</p>
              ) : (
                <table className="w-full border-collapse text-12">
                  <thead>
                    <tr className="border-b border-hairline text-left text-text-muted">
                      <th className="py-1 pr-2 font-normal">Metric</th>
                      <th className="py-1 pr-2 font-normal">{comparison.leftScenario.name}</th>
                      <th className="py-1 pr-2 font-normal">{comparison.rightScenario.name}</th>
                      <th className="py-1 font-normal">Delta (B − A)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.rows.map((row) => (
                      <tr key={row.label} className="border-b border-hairline">
                        <td className="py-1.5 pr-2 text-text-primary">{row.label}</td>
                        <td className="py-1.5 pr-2 font-mono tabular-nums text-text-primary">
                          {row.left}
                        </td>
                        <td className="py-1.5 pr-2 font-mono tabular-nums text-text-primary">
                          {row.right}
                        </td>
                        <td
                          className={`py-1.5 font-mono tabular-nums ${deltaClass(row.deltaDirection, row.higherIsBetter)}`}
                        >
                          {row.deltaText}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
