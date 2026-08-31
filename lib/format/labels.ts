import type { AmountBand, MccGroup } from '@/lib/data/detailRow';

const CHANNEL_LABELS: Record<string, string> = {
  card_present: 'Card present',
  card_not_present: 'Card not present',
};

const AMOUNT_BAND_LABELS: Record<AmountBand, string> = {
  low: 'Under $25',
  mid: '$25–$200',
  high: 'Over $200',
};

const MCC_LABELS: Record<MccGroup, string> = {
  grocery: 'Grocery',
  fuel: 'Fuel',
  travel: 'Travel',
  digital_goods: 'Digital goods',
  electronics: 'Electronics',
  gambling: 'Gambling',
  other: 'Other',
};

const TENURE_BAND_LABELS: Record<'new' | 'established', string> = {
  new: 'New account (under 90 days)',
  established: 'Established account',
};

function titleCase(value: string): string {
  return value
    .split('_')
    .map((part) => (part.length > 0 ? `${part[0]?.toUpperCase() ?? ''}${part.slice(1)}` : part))
    .join(' ');
}

export function formatChannelLabel(channel: string): string {
  return CHANNEL_LABELS[channel] ?? titleCase(channel);
}

export function formatAmountBandLabel(band: AmountBand): string {
  return AMOUNT_BAND_LABELS[band];
}

export function formatMccLabel(mccGroup: MccGroup): string {
  return MCC_LABELS[mccGroup];
}

export function formatTenureBandLabel(tenureBand: 'new' | 'established'): string {
  return TENURE_BAND_LABELS[tenureBand];
}

export function formatHourLabel(hour: number): string {
  if (hour === 0) {
    return 'midnight';
  }
  if (hour === 12) {
    return 'noon';
  }
  if (hour < 12) {
    return `${hour}am`;
  }
  return `${hour - 12}pm`;
}
