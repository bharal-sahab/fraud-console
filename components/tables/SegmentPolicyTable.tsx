'use client';

import { useMemo } from 'react';
import type { SegmentPolicyRow } from '@/lib/engine/segments';
import type { MetricDelta } from '@/lib/engine/metrics';
import type { SegmentationUnlockResult } from '@/lib/engine/segments';
import { formatCurrencyFull } from '@/lib/format/currency';
import { formatConfrontation, formatCount, formatPercent } from '@/lib/format/number';
import type { PolicyMode } from '@/store/policyStore';
import { usePolicyStore } from '@/store/policyStore';
import { SCORE_MAX, SCORE_MIN } from '@/lib/engine/score';

type SegmentPolicyTableProps = {
  rows: SegmentPolicyRow[];
  policyMode: PolicyMode;
  reviewThreshold: number;
  declineThreshold: number;
  segmentationUnlock: SegmentationUnlockResult;
  uniformAtSlidersDelta: MetricDelta | null;
};

const CHANNEL_LABELS: Record<string, string> = {
  card_present: 'Card present',
  card_not_present: 'Card not present',
};

const AMOUNT_BAND_LABELS: Record<string, string> = {
  low: 'Low amount',
  mid: 'Mid amount',
  high: 'High amount',
};

const TENURE_LABELS: Record<string, string> = {
  new: 'New account',
  established: 'Established account',
};

function titleCase(value: string): string {
  return value
    .split('_')
    .map((part) => (part.length > 0 ? `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}` : part))
    .join(' ');
}

export function formatSegmentLabel(segmentId: string): string {
  const [channel, amountBand, mccGroup, tenureBand] = segmentId.split(':');
  const channelLabel = CHANNEL_LABELS[channel ?? ''] ?? titleCase(channel ?? segmentId);
  const amountLabel = AMOUNT_BAND_LABELS[amountBand ?? ''] ?? titleCase(amountBand ?? '');
  const mccLabel = titleCase(mccGroup ?? '');
  const tenureLabel = TENURE_LABELS[tenureBand ?? ''] ?? titleCase(tenureBand ?? '');
  return `${channelLabel}, ${amountLabel}, ${mccLabel}, ${tenureLabel}`;
}

function ThresholdInput({
  value,
  maxAllowed,
  minAllowed,
  editable,
  label,
  onCommit,
}: {
  value: number;
  maxAllowed: number;
  minAllowed: number;
  editable: boolean;
  label: string;
  onCommit: (value: number) => void;
}) {
  if (!editable) {
    return (
      <span className="font-mono text-12 tabular-nums text-text-primary">{value}</span>
    );
  }

  return (
    <input
      type="number"
      min={minAllowed}
      max={maxAllowed}
      step={1}
      defaultValue={value}
      key={`${value}-${maxAllowed}-${minAllowed}`}
      onBlur={(event) => {
        const parsed = Number(event.target.value);
        if (Number.isFinite(parsed)) {
          onCommit(parsed);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.currentTarget.blur();
        }
      }}
      className="w-14 border border-hairline bg-surface px-1 py-0.5 text-right font-mono text-12 tabular-nums text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent"
      aria-label={label}
    />
  );
}

function ModeToggle({
  mode,
  onChange,
}: {
  mode: PolicyMode;
  onChange: (mode: PolicyMode) => void;
}) {
  return (
    <div className="inline-flex border border-hairline" role="group" aria-label="Policy mode">
      {(['uniform', 'segmented'] as const).map((option) => {
        const active = mode === option;
        return (
          <button
            key={option}
            type="button"
            onClick={() => onChange(option)}
            className={`px-2 py-1 text-12 capitalize ${
              active
                ? 'bg-accent text-ground'
                : 'bg-surface-raised text-text-primary hover:bg-surface'
            }`}
            aria-pressed={active}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}

export function SegmentPolicyTable({
  rows,
  policyMode,
  reviewThreshold,
  declineThreshold,
  segmentationUnlock,
  uniformAtSlidersDelta,
}: SegmentPolicyTableProps) {
  const setPolicyMode = usePolicyStore((state) => state.setPolicyMode);
  const setSegmentThresholds = usePolicyStore((state) => state.setSegmentThresholds);
  const applySegmentOptimal = usePolicyStore((state) => state.applySegmentOptimal);

  const sortedRows = useMemo(
    () => [...rows].sort((left, right) => right.n - left.n),
    [rows],
  );

  const unlockDelta = segmentationUnlock.delta;
  const unlockThreshold = segmentationUnlock.uniform.threshold;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ModeToggle mode={policyMode} onChange={setPolicyMode} />
        <button
          type="button"
          onClick={() => applySegmentOptimal()}
          className="border border-hairline bg-surface-raised px-2 py-1 text-12 text-text-primary hover:bg-surface focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
        >
          Apply segment-optimal thresholds
        </button>
      </div>

      <p className="text-12 text-text-primary">
        Segmentation unlocks{' '}
        <span className="font-mono tabular-nums text-positive">
          {formatCurrencyFull(unlockDelta)}
        </span>{' '}
        versus the best single global threshold (
        <span className="font-mono tabular-nums">{unlockThreshold}</span>
        ). Most of that comes from{' '}
        <span className="text-text-primary">
          {formatSegmentLabel(segmentationUnlock.topSegmentId)}
        </span>
        .
      </p>

      {uniformAtSlidersDelta !== null && policyMode === 'segmented' ? (
        <p className="text-12 text-text-muted">
          This policy vs uniform at these sliders:{' '}
          <span
            className={`font-mono tabular-nums ${
              uniformAtSlidersDelta.netValue >= 0 ? 'text-positive' : 'text-negative'
            }`}
          >
            {uniformAtSlidersDelta.netValue >= 0 ? '▲' : '▼'}{' '}
            {formatCurrencyFull(Math.abs(uniformAtSlidersDelta.netValue))}
          </span>
        </p>
      ) : null}

      <div className="max-h-72 overflow-auto border border-hairline">
        <table className="w-full min-w-[720px] border-collapse text-12">
          <thead className="sticky top-0 bg-surface-raised">
            <tr className="border-b border-hairline text-left text-text-muted">
              <th className="px-2 py-1.5 font-normal">Segment</th>
              <th className="px-2 py-1.5 font-normal">Volume</th>
              <th className="px-2 py-1.5 font-normal">Fraud rate</th>
              <th className="px-2 py-1.5 font-normal">Review above</th>
              <th className="px-2 py-1.5 font-normal">Decline above</th>
              <th className="px-2 py-1.5 font-normal">Net value</th>
              <th className="px-2 py-1.5 font-normal">Confrontation</th>
            </tr>
          </thead>
          <tbody>
            {sortedRows.map((row) => {
              const editable = policyMode === 'segmented';
              const displayReview = editable ? row.reviewThreshold : reviewThreshold;
              const displayDecline = editable ? row.declineThreshold : declineThreshold;

              return (
                <tr key={row.id} className="border-b border-hairline">
                  <td className="px-2 py-1.5 text-text-primary">{formatSegmentLabel(row.id)}</td>
                  <td className="px-2 py-1.5 font-mono tabular-nums text-text-primary">
                    {formatCount(row.n)}
                  </td>
                  <td className="px-2 py-1.5 font-mono tabular-nums text-text-primary">
                    {formatPercent(row.fraudRate)}
                  </td>
                  <td className="px-2 py-1.5">
                    <ThresholdInput
                      value={displayReview}
                      minAllowed={SCORE_MIN}
                      maxAllowed={displayDecline}
                      editable={editable}
                      label={`Review above, ${formatSegmentLabel(row.id)}`}
                      onCommit={(value) =>
                        setSegmentThresholds(row.id, value, row.declineThreshold)
                      }
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <ThresholdInput
                      value={displayDecline}
                      minAllowed={displayReview}
                      maxAllowed={SCORE_MAX}
                      editable={editable}
                      label={`Decline above, ${formatSegmentLabel(row.id)}`}
                      onCommit={(value) =>
                        setSegmentThresholds(row.id, row.reviewThreshold, value)
                      }
                    />
                  </td>
                  <td className="px-2 py-1.5 font-mono tabular-nums text-text-primary">
                    {formatCurrencyFull(row.netValue)}
                  </td>
                  <td className="px-2 py-1.5 font-mono tabular-nums text-text-primary">
                    {formatConfrontation(row.confrontation)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
