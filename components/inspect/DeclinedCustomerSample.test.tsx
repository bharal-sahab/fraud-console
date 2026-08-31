import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DeclinedCustomerSample,
  declinedSampleCaption,
  filterDeclinedGenuine,
} from '@/components/inspect/DeclinedCustomerSample';
import { HeadlineStrip } from '@/components/metrics/HeadlineStrip';
import type { DetailTransaction } from '@/lib/data/detailRow';
import { buildPolicyFromState, usePolicyStore } from '@/store/policyStore';
import { buildSegmentFromRows } from '@/lib/engine/prefix';
import { formatCount } from '@/lib/format/number';

const GENUINE_DECLINED: DetailTransaction = {
  index: 0,
  transactionId: 'TXN-DECLINED-GENUINE',
  timestamp: '2026-01-01T12:00:00Z',
  amount: 85,
  isFraud: 0,
  channel: 'card_present',
  mccGroup: 'grocery',
  accountTenureDays: 1825,
  amountVsP90: 0.5,
  txnVelocity1h: 0,
  distinctMcc24h: 1,
  isNewMerchant: 0,
  hourOfDay: 12,
  isCrossBorder: 0,
  score: 820,
  weight: 1,
  contribFeatures: ['amount', 'hour_of_day', 'account_tenure_days', 'mcc_grocery'],
  contribValues: [0.1, 0.1, -0.2, -0.1],
};

const GENUINE_APPROVED: DetailTransaction = {
  ...GENUINE_DECLINED,
  index: 1,
  transactionId: 'TXN-APPROVED-GENUINE',
  score: 200,
};

const PREFIX_GENUINE_DECLINES = 8;

function seedStore() {
  const declinedPrefixRows = Array.from({ length: PREFIX_GENUINE_DECLINES }, () => ({
    isFraud: 0,
    amount: 85,
    score: 820,
  }));
  const segments = [
    buildSegmentFromRows('card_present:mid:grocery:established', [
      ...declinedPrefixRows,
      { isFraud: 0, amount: 85, score: 200 },
    ]),
  ];
  usePolicyStore.getState().initializeDataset(segments, [GENUINE_DECLINED, GENUINE_APPROVED]);
  usePolicyStore.getState().setReviewThreshold(400);
  usePolicyStore.getState().setDeclineThreshold(700);
}

describe('DeclinedCustomerSample', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    seedStore();
  });

  it('lists a known declined genuine transaction for a strict policy', () => {
    const falseDeclineCount = usePolicyStore.getState().current?.falseDeclineCount ?? 0;
    render(<DeclinedCustomerSample falseDeclineCount={falseDeclineCount} />);

    expect(screen.getByText('$85.00')).toBeTruthy();
    expect(screen.getByText('Grocery')).toBeTruthy();
    expect(screen.getByText('5 years')).toBeTruthy();
  });

  it('shows empty state when the engine declines no genuine customers', () => {
    usePolicyStore.getState().setReviewThreshold(999);
    usePolicyStore.getState().setDeclineThreshold(999);
    const falseDeclineCount = usePolicyStore.getState().current?.falseDeclineCount ?? -1;

    render(<DeclinedCustomerSample falseDeclineCount={falseDeclineCount} />);

    expect(falseDeclineCount).toBe(0);
    expect(screen.getByText('The current policy is not declining genuine customers.')).toBeTruthy();
  });

  it('uses the engine population count, not the sample length', () => {
    const current = usePolicyStore.getState().current;
    expect(current).not.toBeNull();
    if (current === null) {
      return;
    }

    expect(current.falseDeclineCount).toBe(PREFIX_GENUINE_DECLINES);
    expect(current.falseDeclineCount).toBe(current.bands.decline.legitCount);

    render(<DeclinedCustomerSample falseDeclineCount={current.falseDeclineCount} />);

    expect(
      screen.getByText(declinedSampleCaption(1, current.falseDeclineCount)),
    ).toBeTruthy();
    expect(screen.queryByText(/Showing 1 of 1 genuine/)).toBeNull();
  });

  it('F9 estimated count matches headline falseDeclineCount from the same evaluation', () => {
    const current = usePolicyStore.getState().current;
    const delta = usePolicyStore.getState().delta;
    expect(current).not.toBeNull();
    expect(delta).not.toBeNull();
    if (current === null || delta === null) {
      return;
    }

    render(
      <>
        <HeadlineStrip metrics={current} delta={delta} />
        <DeclinedCustomerSample falseDeclineCount={current.falseDeclineCount} />
      </>,
    );

    const formatted = formatCount(current.falseDeclineCount);
    expect(screen.getByText(`${formatted} customers`)).toBeTruthy();
    expect(screen.getByText(declinedSampleCaption(1, current.falseDeclineCount))).toBeTruthy();
    expect(current.falseDeclineCount).toBe(usePolicyStore.getState().current?.falseDeclineCount);
  });

  it('keeps the engine count when the 5k sample has no examples', () => {
    usePolicyStore.getState().initializeDataset(
      [
        buildSegmentFromRows('card_present:mid:grocery:established', [
          { isFraud: 0, amount: 85, score: 820 },
        ]),
      ],
      [GENUINE_APPROVED],
    );
    usePolicyStore.getState().setReviewThreshold(400);
    usePolicyStore.getState().setDeclineThreshold(700);

    const current = usePolicyStore.getState().current;
    expect(current?.falseDeclineCount).toBe(1);
    if (current === null) {
      return;
    }

    render(<DeclinedCustomerSample falseDeclineCount={current.falseDeclineCount} />);

    expect(screen.getByText(declinedSampleCaption(0, 1))).toBeTruthy();
    expect(
      screen.getByText('None of those customers appear in this 5,000-row sample.'),
    ).toBeTruthy();
  });

  it('filterDeclinedGenuine returns fixture rows for a declining policy', () => {
    const policy = buildPolicyFromState('test', 400, 700, 'uniform', {});
    const declined = filterDeclinedGenuine([GENUINE_DECLINED, GENUINE_APPROVED], policy);
    expect(declined.map((row) => row.transactionId)).toEqual(['TXN-DECLINED-GENUINE']);
  });
});
