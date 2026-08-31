'use client';

import * as Tooltip from '@radix-ui/react-tooltip';
import type { MetricDelta, PolicyMetrics } from '@/lib/engine/metrics';
import { formatCurrencyFull, formatCurrencyHeadline } from '@/lib/format/currency';
import {
  deltaDirection,
  formatBps,
  formatConfrontation,
  formatCount,
  formatPercent,
  formatPercentDelta,
} from '@/lib/format/number';

type HeadlineStripProps = {
  metrics: PolicyMetrics;
  delta: MetricDelta;
};

type MetricCardProps = {
  label: string;
  value: string;
  subValue?: string;
  deltaText: string;
  deltaDirection: 'up' | 'down' | 'flat';
  definition: string;
  emphasize?: boolean;
};

function MetricCard({
  label,
  value,
  subValue,
  deltaText,
  deltaDirection: direction,
  definition,
  emphasize = false,
}: MetricCardProps) {
  const deltaColor =
    direction === 'up'
      ? 'text-positive'
      : direction === 'down'
        ? 'text-negative'
        : 'text-text-muted';

  return (
    <Tooltip.Provider delayDuration={200}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <button
            type="button"
            className={`flex min-w-0 flex-1 flex-col gap-0.5 border border-hairline bg-surface px-3 py-2 text-left ${emphasize ? 'border-l-2 border-l-decline' : ''}`}
          >
            <p className="text-12 text-text-muted">{label}</p>
            <p className={`font-mono tabular-nums ${emphasize ? 'text-20' : 'text-16'} text-text-primary`}>
              {value}
            </p>
            {subValue !== undefined ? (
              <p className="font-mono text-12 tabular-nums text-text-muted">{subValue}</p>
            ) : null}
            <p className={`font-mono text-12 tabular-nums ${deltaColor}`}>{deltaText}</p>
          </button>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Content
            className="max-w-xs border border-hairline bg-surface-raised px-2 py-1.5 text-12 text-text-primary"
            sideOffset={4}
          >
            {definition}
            <Tooltip.Arrow className="fill-surface-raised" />
          </Tooltip.Content>
        </Tooltip.Portal>
      </Tooltip.Root>
    </Tooltip.Provider>
  );
}

function formatSignedCurrencyDelta(value: number): string {
  const direction = deltaDirection(value);
  if (direction === 'flat') {
    return '$0.00 vs baseline';
  }
  const glyph = direction === 'up' ? '▲' : '▼';
  return `${glyph} ${formatCurrencyFull(Math.abs(value))} vs baseline`;
}

export function HeadlineStrip({ metrics, delta }: HeadlineStripProps) {
  return (
    <div className="grid grid-cols-5 gap-2 max-[1279px]:grid-cols-2 max-[640px]:grid-cols-1">
      <MetricCard
        label="Net policy value"
        value={formatCurrencyHeadline(metrics.netValue)}
        deltaText={formatSignedCurrencyDelta(delta.netValue)}
        deltaDirection={deltaDirection(delta.netValue)}
        definition="Sum of expected ledger value over the scored window under the current policy."
      />
      <MetricCard
        label="Fraud loss"
        value={formatCurrencyHeadline(metrics.fraudLoss)}
        subValue={formatBps(metrics.fraudLossBps)}
        deltaText={formatSignedCurrencyDelta(delta.fraudLoss)}
        deltaDirection={deltaDirection(-delta.fraudLoss)}
        definition="Dollars of fraud approved or expected to pass step-up, as basis points of approved volume."
      />
      <MetricCard
        label="False decline cost"
        value={formatCurrencyHeadline(Math.abs(metrics.falseDeclineCost))}
        subValue={`${formatCount(metrics.falseDeclineCount)} customers`}
        deltaText={formatSignedCurrencyDelta(delta.falseDeclineCost)}
        deltaDirection={deltaDirection(-delta.falseDeclineCost)}
        definition="Relationship cost from genuine customers declined by the current policy."
      />
      <MetricCard
        label="Approval rate"
        value={formatPercent(metrics.approvalRate)}
        deltaText={formatPercentDelta(delta.approvalRate)}
        deltaDirection={deltaDirection(delta.approvalRate)}
        definition="Share of genuine transactions approved outright without step-up or decline."
      />
      <MetricCard
        label="Confrontation"
        value={formatConfrontation(metrics.confrontation)}
        subValue="Good customers per fraudster stopped"
        deltaText={`${formatConfrontation(Math.abs(delta.confrontation))} Δ vs baseline`}
        deltaDirection={deltaDirection(-delta.confrontation)}
        definition="False declines divided by fraud declines — good customers declined per fraudster stopped."
        emphasize
      />
    </div>
  );
}
