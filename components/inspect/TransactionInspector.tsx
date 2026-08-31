'use client';

import { useMemo, useState } from 'react';
import {
  amountBandFromAmount,
  tenureBandFromDays,
  type DetailTransaction,
} from '@/lib/data/detailRow';
import { decisionForTransaction } from '@/lib/explain/decision';
import { reasonCodesForTransaction } from '@/lib/explain/reasonCodes';
import { formatCurrencyFull } from '@/lib/format/currency';
import {
  formatAmountBandLabel,
  formatChannelLabel,
  formatMccLabel,
  formatTenureBandLabel,
} from '@/lib/format/labels';
import { formatAccountTenure } from '@/lib/format/tenure';
import { buildPolicyFromState, usePolicyStore } from '@/store/policyStore';

type TransactionInspectorProps = {
  selectedTransactionId?: string | null;
  onSelectTransaction?: (transactionId: string) => void;
};

const DECISION_COPY = {
  APPROVE: { glyph: '✓', label: 'Approve', className: 'text-approve' },
  STEP_UP: { glyph: '?', label: 'Step-up', className: 'text-step-up' },
  DECLINE: { glyph: '✕', label: 'Decline', className: 'text-decline' },
} as const;

function ReasonDirectionGlyph({ direction }: { direction: 'raised' | 'lowered' }) {
  if (direction === 'raised') {
    return <span className="text-decline" aria-label="Raised assessed risk">▲</span>;
  }
  return <span className="text-approve" aria-label="Lowered assessed risk">▼</span>;
}

function SelectedTransaction({
  tx,
  policyName,
  reviewThreshold,
  declineThreshold,
  policyMode,
  overrides,
}: {
  tx: DetailTransaction;
  policyName: string;
  reviewThreshold: number;
  declineThreshold: number;
  policyMode: 'uniform' | 'segmented';
  overrides: Record<string, { reviewThreshold: number; declineThreshold: number }>;
}) {
  const policy = buildPolicyFromState(
    policyName,
    reviewThreshold,
    declineThreshold,
    policyMode,
    overrides,
  );
  const decision = decisionForTransaction(policy, tx);
  const decisionCopy = DECISION_COPY[decision];
  const reasonCodes = reasonCodesForTransaction(tx, tx.contribFeatures, tx.contribValues);
  const amountBand = amountBandFromAmount(tx.amount);
  const tenureBand = tenureBandFromDays(tx.accountTenureDays);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-12">
        <p className="text-text-muted">Amount</p>
        <p className="font-mono tabular-nums text-text-primary">{formatCurrencyFull(tx.amount)}</p>
        <p className="text-text-muted">Channel</p>
        <p className="text-text-primary">{formatChannelLabel(tx.channel)}</p>
        <p className="text-text-muted">Amount band</p>
        <p className="text-text-primary">{formatAmountBandLabel(amountBand)}</p>
        <p className="text-text-muted">Merchant category</p>
        <p className="text-text-primary">{formatMccLabel(tx.mccGroup)}</p>
        <p className="text-text-muted">Account tenure</p>
        <p className="text-text-primary">
          {formatAccountTenure(tx.accountTenureDays)} ({formatTenureBandLabel(tenureBand)})
        </p>
        <p className="text-text-muted">Score</p>
        <p className="font-mono tabular-nums text-text-primary">{tx.score}</p>
        <p className="text-text-muted">Decision</p>
        <p className={`font-medium ${decisionCopy.className}`}>
          <span aria-hidden="true">{decisionCopy.glyph} </span>
          {decisionCopy.label}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-1 text-12 text-text-muted">Reason codes</p>
        <ul className="space-y-2">
          {reasonCodes.map((reason, index) => (
            <li key={`${tx.transactionId}-${index}`} className="flex gap-2 text-12 text-text-primary">
              <ReasonDirectionGlyph direction={reason.direction} />
              <span>{reason.text}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function TransactionInspector({
  selectedTransactionId: selectedTransactionIdProp,
  onSelectTransaction,
}: TransactionInspectorProps) {
  const detail = usePolicyStore((state) => state.detail);
  const policyName = usePolicyStore((state) => state.policyName);
  const reviewThreshold = usePolicyStore((state) => state.reviewThreshold);
  const declineThreshold = usePolicyStore((state) => state.declineThreshold);
  const policyMode = usePolicyStore((state) => state.policyMode);
  const overrides = usePolicyStore((state) => state.overrides);

  const [searchQuery, setSearchQuery] = useState('');
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);

  const selectedTransactionId = selectedTransactionIdProp ?? internalSelectedId;

  const handleSelect = (transactionId: string) => {
    if (onSelectTransaction) {
      onSelectTransaction(transactionId);
    } else {
      setInternalSelectedId(transactionId);
    }
  };

  const filteredRows = useMemo(() => {
    const rows = detail ?? [];
    const query = searchQuery.trim().toLowerCase();
    if (query === '') {
      return rows;
    }
    return rows.filter((row) => row.transactionId.toLowerCase().includes(query));
  }, [detail, searchQuery]);

  const selectedRow = useMemo(() => {
    const rows = detail ?? [];
    if (selectedTransactionId === null) {
      return filteredRows[0] ?? null;
    }
    return rows.find((row) => row.transactionId === selectedTransactionId) ?? null;
  }, [detail, filteredRows, selectedTransactionId]);

  if (detail === null || detail.length === 0) {
    return (
      <p className="text-12 text-text-muted">
        Transaction detail is unavailable until the dataset loads.
      </p>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <label className="flex flex-col gap-1 text-12 text-text-muted">
        Search by transaction ID
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Exact ID match"
          className="border border-hairline bg-surface-raised px-2 py-1 font-mono text-12 text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent"
        />
      </label>

      <div className="max-h-28 overflow-y-auto border border-hairline">
        <table className="w-full border-collapse text-12">
          <thead className="sticky top-0 bg-surface-raised">
            <tr className="border-b border-hairline text-left text-text-muted">
              <th className="px-2 py-1 font-normal">ID</th>
              <th className="px-2 py-1 font-normal">Amount</th>
              <th className="px-2 py-1 font-normal">Score</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.slice(0, 100).map((row) => {
              const selected = selectedRow?.transactionId === row.transactionId;
              return (
                <tr
                  key={row.transactionId}
                  className={`cursor-pointer border-b border-hairline ${selected ? 'bg-surface-raised' : 'hover:bg-surface'}`}
                  onClick={() => handleSelect(row.transactionId)}
                >
                  <td className="px-2 py-1 font-mono tabular-nums text-text-primary">
                    <button
                      type="button"
                      className="text-left font-mono tabular-nums hover:underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      aria-pressed={selected}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleSelect(row.transactionId);
                      }}
                    >
                      {row.transactionId}
                      <span className="sr-only">{` Inspect transaction ${row.transactionId}`}</span>
                    </button>
                  </td>
                  <td className="px-2 py-1 font-mono tabular-nums text-text-primary">
                    {formatCurrencyFull(row.amount)}
                  </td>
                  <td className="px-2 py-1 font-mono tabular-nums text-text-primary">{row.score}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selectedRow === null ? (
        <p className="text-12 text-text-muted">No matching transaction in the detail sample.</p>
      ) : (
        <SelectedTransaction
          tx={selectedRow}
          policyName={policyName}
          reviewThreshold={reviewThreshold}
          declineThreshold={declineThreshold}
          policyMode={policyMode}
          overrides={overrides}
        />
      )}
    </div>
  );
}