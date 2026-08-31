import type { DetailTransaction } from '@/lib/data/detailRow';
import { formatCurrencyFull } from '@/lib/format/currency';
import { formatHourLabel, formatMccLabel } from '@/lib/format/labels';
import { formatAccountTenure } from '@/lib/format/tenure';

export type ReasonDirection = 'raised' | 'lowered';

type ReasonTemplate = (tx: DetailTransaction) => string;

function formatRatio(value: number): string {
  return value.toFixed(1).replace(/\.0$/, '');
}

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? `1 ${singular}` : `${count} ${pluralForm}`;
}

const amountReason: ReasonTemplate = (tx) =>
  `Transaction amount of ${formatCurrencyFull(tx.amount)}`;

const amountVsP90Reason: ReasonTemplate = (tx) => {
  if (tx.amountVsP90 >= 1) {
    return `Amount is ${formatRatio(tx.amountVsP90)}× this cardholder's usual ceiling`;
  }
  if (tx.amountVsP90 >= 0.75) {
    return 'Amount is near this cardholder\'s usual spending ceiling';
  }
  return 'Amount is well below this cardholder\'s typical spending';
};

const txnVelocityReason: ReasonTemplate = (tx) => {
  const count = tx.txnVelocity1h;
  if (count === 0) {
    return 'No other transactions on this card in the past hour';
  }
  return `${plural(count, 'transaction', 'transactions')} on this card in the past hour`;
};

const distinctMccReason: ReasonTemplate = (tx) => {
  const count = tx.distinctMcc24h;
  if (count === 0) {
    return 'Only one merchant category used on this card in the past day';
  }
  return `${plural(count, 'different merchant category', 'different merchant categories')} in the past 24 hours`;
};

const newMerchantReason: ReasonTemplate = (tx) => {
  if (tx.isNewMerchant === 1) {
    if (tx.channel === 'card_not_present') {
      return 'Card-not-present at a merchant never used before';
    }
    return 'First-time purchase at this merchant for this cardholder';
  }
  return 'Returning customer at this merchant';
};

const crossBorderReason: ReasonTemplate = (tx) => {
  if (tx.isCrossBorder === 1) {
    return 'Cross-border transaction outside the home country';
  }
  return 'Domestic transaction in the home country';
};

const cardNotPresentReason: ReasonTemplate = (tx) => {
  if (tx.channel === 'card_not_present') {
    return 'Card-not-present transaction with no physical card at the point of sale';
  }
  return 'Card-present transaction with the physical card at the terminal';
};

const hourOfDayReason: ReasonTemplate = (tx) => {
  const label = formatHourLabel(tx.hourOfDay);
  if (tx.hourOfDay >= 0 && tx.hourOfDay <= 5) {
    return `Transaction at ${label}, outside this account's normal pattern`;
  }
  if (tx.hourOfDay >= 22) {
    return `Transaction at ${label}, later than this account's typical activity`;
  }
  return `Transaction at ${label}`;
};

const accountTenureReason: ReasonTemplate = (tx) => {
  const tenure = formatAccountTenure(tx.accountTenureDays);
  if (tx.accountTenureDays < 90) {
    return `Account open for ${tenure}, a relatively new relationship`;
  }
  return `Long-standing account open for ${tenure}`;
};

function mccCategoryReason(category: string): ReasonTemplate {
  return (tx) => {
    const label = formatMccLabel(tx.mccGroup);
    if (tx.mccGroup === category) {
      return `Purchase in the ${label.toLowerCase()} merchant category`;
    }
    return `Merchant category is ${label.toLowerCase()}, not the reference retail group`;
  };
}

const mccGroceryReason = mccCategoryReason('grocery');
const mccFuelReason = mccCategoryReason('fuel');
const mccTravelReason = mccCategoryReason('travel');
const mccDigitalGoodsReason = mccCategoryReason('digital_goods');
const mccElectronicsReason = mccCategoryReason('electronics');
const mccGamblingReason = mccCategoryReason('gambling');
const mccOtherReason: ReasonTemplate = (tx) => {
  const label = formatMccLabel(tx.mccGroup);
  return `Purchase in the ${label.toLowerCase()} merchant category`;
};

const unknownFeatureReason: ReasonTemplate = () =>
  'An unusual pattern in this transaction profile stood out to the model';

export const FEATURE_REASON_CATALOGUE: Record<string, ReasonTemplate> = {
  amount: amountReason,
  amount_vs_p90: amountVsP90Reason,
  txn_velocity_1h: txnVelocityReason,
  distinct_mcc_24h: distinctMccReason,
  is_new_merchant: newMerchantReason,
  is_cross_border: crossBorderReason,
  is_card_not_present: cardNotPresentReason,
  hour_of_day: hourOfDayReason,
  account_tenure_days: accountTenureReason,
  mcc_grocery: mccGroceryReason,
  mcc_fuel: mccFuelReason,
  mcc_travel: mccTravelReason,
  mcc_digital_goods: mccDigitalGoodsReason,
  mcc_electronics: mccElectronicsReason,
  mcc_gambling: mccGamblingReason,
  mcc_other: mccOtherReason,
};

export function reasonTextForFeature(feature: string, tx: DetailTransaction): string {
  const template = FEATURE_REASON_CATALOGUE[feature] ?? unknownFeatureReason;
  return template(tx);
}
