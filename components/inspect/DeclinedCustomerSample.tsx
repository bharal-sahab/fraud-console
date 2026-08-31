'use client';

import { useMemo } from 'react';
import { decisionForTransaction } from '@/lib/explain/decision';
import { formatCurrencyFull } from '@/lib/format/currency';
import { formatMccLabel } from '@/lib/format/labels';
import { formatCount } from '@/lib/format/number';
import { formatAccountTenure } from '@/lib/format/tenure';
import type { DetailTransaction } from '@/lib/data/detailRow';
import { buildPolicyFromState, usePolicyStore } from '@/store/policyStore';

const VISIBLE_LIMIT = 25;

type DeclinedCustomerSampleProps = {
  onSelectTransaction?: (transactionId: string) => void;
  falseDeclineCount: number;
};

export function declinedSampleCaption(shownInSample: number, populationCount: number): string {
  return `Showing ${shownInSample} of ${formatCount(populationCount)} genuine customers this policy declines`;
}

export function DeclinedCustomerSample({
  onSelectTransaction,
  falseDeclineCount,
}: DeclinedCustomerSampleProps) {
  const detail = usePolicyStore((state) => state.detail);
  const policyName = usePolicyStore((state) => state.policyName);
  const reviewThreshold = usePolicyStore((state) => state.reviewThreshold);
  const declineThreshold = usePolicyStore((state) => state.declineThreshold);
  const policyMode = usePolicyStore((state) => state.policyMode);
  const overrides = usePolicyStore((state) => state.overrides);

  const declinedGenuine = useMemo(() => {
    if (detail === null) {
      return [];
    }

    const policy = buildPolicyFromState(
      policyName,
      reviewThreshold,
      declineThreshold,
      policyMode,
      overrides,
    );

    return detail.filter(
      (row) => row.isFraud === 0 && decisionForTransaction(policy, row) === 'DECLINE',
    );
  }, [detail, policyName, reviewThreshold, declineThreshold, policyMode, overrides]);

  if (detail === null) {
    return (
      <p className="text-12 text-text-muted" role="status">
        Declined customer detail is unavailable until the dataset loads.
      </p>
    );
  }

  if (falseDeclineCount === 0) {
    return (
      <p className="text-12 text-text-muted" role="status">
        The current policy is not declining genuine customers.
      </p>
    );
  }

  const visibleRows = declinedGenuine.slice(0, VISIBLE_LIMIT);
  const caption = declinedSampleCaption(visibleRows.length, falseDeclineCount);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <p className="text-12 text-text-muted">{caption}</p>
      {visibleRows.length === 0 ? (
        <p className="text-12 text-text-muted" role="status">
          None of those customers appear in this 5,000-row sample.
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <table className="w-full border-collapse text-12">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-hairline text-left text-text-muted">
                <th className="py-1 pr-2 font-normal">Amount</th>
                <th className="py-1 pr-2 font-normal">Merchant category</th>
                <th className="py-1 font-normal">Account tenure</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => (
                <SampleRow
                  key={row.transactionId}
                  row={row}
                  onSelectTransaction={onSelectTransaction}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SampleRow({
  row,
  onSelectTransaction,
}: {
  row: DetailTransaction;
  onSelectTransaction?: (transactionId: string) => void;
}) {
  const selectable = onSelectTransaction !== undefined;
  const select = () => onSelectTransaction?.(row.transactionId);

  return (
    <tr
      className={`border-b border-hairline ${selectable ? 'hover:bg-surface-raised' : ''}`}
      onClick={selectable ? select : undefined}
    >
      <td className="py-1.5 pr-2 font-mono tabular-nums text-text-primary">
        {selectable ? (
          <button
            type="button"
            className="text-left font-mono tabular-nums hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
            onClick={(event) => {
              event.stopPropagation();
              select();
            }}
          >
            {formatCurrencyFull(row.amount)}
            <span className="sr-only">{` Inspect declined genuine transaction ${row.transactionId}`}</span>
          </button>
        ) : (
          formatCurrencyFull(row.amount)
        )}
      </td>
      <td className="py-1.5 pr-2 text-text-primary">{formatMccLabel(row.mccGroup)}</td>
      <td className="py-1.5 text-text-primary">{formatAccountTenure(row.accountTenureDays)}</td>
    </tr>
  );
}

export function filterDeclinedGenuine(
  detail: DetailTransaction[],
  policy: ReturnType<typeof buildPolicyFromState>,
): DetailTransaction[] {
  return detail.filter(
    (row) => row.isFraud === 0 && decisionForTransaction(policy, row) === 'DECLINE',
  );
}
