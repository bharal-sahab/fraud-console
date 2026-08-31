import type { DetailSample } from './schema';
import { AMOUNT_BANDS, MCC_GROUPS } from './schema';

export type MccGroup = (typeof MCC_GROUPS)[number];
export type AmountBand = (typeof AMOUNT_BANDS)[number];

export type DetailTransaction = {
  index: number;
  transactionId: string;
  timestamp: string;
  amount: number;
  isFraud: 0 | 1;
  channel: 'card_present' | 'card_not_present';
  mccGroup: MccGroup;
  accountTenureDays: number;
  amountVsP90: number;
  txnVelocity1h: number;
  distinctMcc24h: number;
  isNewMerchant: 0 | 1;
  hourOfDay: number;
  isCrossBorder: 0 | 1;
  score: number;
  weight: number;
  contribFeatures: [string, string, string, string];
  contribValues: [number, number, number, number];
};

export function amountBandFromAmount(amount: number): AmountBand {
  if (amount < 25) {
    return 'low';
  }
  if (amount <= 200) {
    return 'mid';
  }
  return 'high';
}

export function tenureBandFromDays(days: number): 'new' | 'established' {
  return days < 90 ? 'new' : 'established';
}

export function policySegmentIdForTransaction(tx: DetailTransaction): string {
  return `${tx.channel}:${amountBandFromAmount(tx.amount)}`;
}

export function detailRowAt(detail: DetailSample, index: number): DetailTransaction {
  const contribFeatures = detail.contrib_features[index];
  const contribValues = detail.contrib_values[index];
  if (contribFeatures === undefined || contribValues === undefined) {
    throw new Error(`Detail row ${index} is missing contribution arrays`);
  }

  const mccGroup = detail.mcc_group[index];
  const channel = detail.channel[index];
  const isFraud = detail.is_fraud[index];

  if (mccGroup === undefined || channel === undefined || isFraud === undefined) {
    throw new Error(`Detail row ${index} is missing required fields`);
  }

  return {
    index,
    transactionId: detail.transaction_id[index] ?? '',
    timestamp: detail.timestamp[index] ?? '',
    amount: detail.amount[index] ?? 0,
    isFraud,
    channel,
    mccGroup,
    accountTenureDays: detail.account_tenure_days[index] ?? 0,
    amountVsP90: detail.amount_vs_p90[index] ?? 0,
    txnVelocity1h: detail.txn_velocity_1h[index] ?? 0,
    distinctMcc24h: detail.distinct_mcc_24h[index] ?? 0,
    isNewMerchant: detail.is_new_merchant[index] ?? 0,
    hourOfDay: detail.hour_of_day[index] ?? 0,
    isCrossBorder: detail.is_cross_border[index] ?? 0,
    score: detail.score[index] ?? 0,
    weight: detail.weight[index] ?? 1,
    contribFeatures: [
      contribFeatures[0] ?? '',
      contribFeatures[1] ?? '',
      contribFeatures[2] ?? '',
      contribFeatures[3] ?? '',
    ],
    contribValues: [
      contribValues[0] ?? 0,
      contribValues[1] ?? 0,
      contribValues[2] ?? 0,
      contribValues[3] ?? 0,
    ],
  };
}

export function detailRowsFromSample(detail: DetailSample): DetailTransaction[] {
  const rows: DetailTransaction[] = [];
  for (let index = 0; index < detail.transaction_id.length; index += 1) {
    rows.push(detailRowAt(detail, index));
  }
  return rows;
}
