import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, beforeEach } from 'vitest';
import { TransactionInspector } from '@/components/inspect/TransactionInspector';
import type { DetailTransaction } from '@/lib/data/detailRow';
import { usePolicyStore } from '@/store/policyStore';
import { buildSegmentFromRows } from '@/lib/engine/prefix';

const FIXTURE_TX: DetailTransaction = {
  index: 0,
  transactionId: 'TXN-INSPECT-001',
  timestamp: '2026-01-01T03:00:00Z',
  amount: 120.5,
  isFraud: 0,
  channel: 'card_not_present',
  mccGroup: 'grocery',
  accountTenureDays: 800,
  amountVsP90: 2.1,
  txnVelocity1h: 2,
  distinctMcc24h: 1,
  isNewMerchant: 1,
  hourOfDay: 3,
  isCrossBorder: 0,
  score: 780,
  weight: 1,
  contribFeatures: ['amount_vs_p90', 'txn_velocity_1h', 'is_new_merchant', 'hour_of_day'],
  contribValues: [1.2, 0.6, 0.3, -0.1],
};

describe('TransactionInspector', () => {
  beforeEach(() => {
    const segments = [
      buildSegmentFromRows('card_not_present:mid:grocery:established', [
        { isFraud: 0, amount: 120.5, score: 780 },
      ]),
    ];
    usePolicyStore.getState().initializeDataset(segments, [FIXTURE_TX]);
  });

  it('finds a fixture id, shows four reasons, and hides raw feature names', () => {
    const { container } = render(<TransactionInspector />);

    const search = screen.getByLabelText('Search by transaction ID');
    fireEvent.change(search, { target: { value: 'TXN-INSPECT-001' } });

    expect(screen.getByText('TXN-INSPECT-001')).toBeTruthy();
    expect(screen.getByText(/Reason codes/i)).toBeTruthy();

    const reasonItems = screen.getAllByRole('listitem');
    expect(reasonItems).toHaveLength(4);

    expect(container.textContent).not.toContain('amount_vs_p90');
    expect(container.textContent).not.toMatch(/coef|beta|β/i);
  });
});
