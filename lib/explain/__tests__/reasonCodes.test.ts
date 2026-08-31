import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { detailRowAt } from '@/lib/data/detailRow';
import { parseFullDataset } from '@/lib/data/loader';
import { FEATURE_REASON_CATALOGUE } from '@/lib/explain/catalogue';
import { reasonCodesForTransaction } from '@/lib/explain/reasonCodes';
import type { DetailTransaction } from '@/lib/data/detailRow';

const RAW_FEATURE_PATTERN =
  /amount_vs_p90|txn_velocity|distinct_mcc|is_new_merchant|is_cross_border|is_card_not_present|hour_of_day|account_tenure|mcc_|coef|β|beta/i;

function baseFixture(overrides: Partial<DetailTransaction> = {}): DetailTransaction {
  return {
    index: 0,
    transactionId: 'TXN-FIXTURE-001',
    timestamp: '2026-01-01T03:00:00Z',
    amount: 174.23,
    isFraud: 0,
    channel: 'card_not_present',
    mccGroup: 'gambling',
    accountTenureDays: 2800,
    amountVsP90: 6.2,
    txnVelocity1h: 4,
    distinctMcc24h: 3,
    isNewMerchant: 1,
    hourOfDay: 3,
    isCrossBorder: 0,
    score: 850,
    weight: 1,
    contribFeatures: ['amount_vs_p90', 'txn_velocity_1h', 'is_new_merchant', 'hour_of_day'],
    contribValues: [1.5, 0.8, 0.4, -0.2],
    ...overrides,
  };
}

function contribNumbersLeak(text: string, values: readonly number[]): string | null {
  for (const value of values) {
    const abs = Math.abs(value);
    const candidates = new Set([
      value.toString(),
      value.toFixed(1),
      value.toFixed(2),
      value.toFixed(3),
      abs.toString(),
      abs.toFixed(1),
      abs.toFixed(2),
      abs.toFixed(3),
    ]);

    for (const candidate of candidates) {
      if (candidate.length >= 4 && text.includes(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function seededIndices(count: number, max: number, seed: number): number[] {
  const indices: number[] = [];
  let state = seed;
  const used = new Set<number>();

  while (indices.length < count) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    const index = state % max;
    if (!used.has(index)) {
      used.add(index);
      indices.push(index);
    }
  }

  return indices;
}

describe('reasonCodesForTransaction', () => {
  it('maps fixture features to CSR copy without raw names', () => {
    const tx = baseFixture();
    const codes = reasonCodesForTransaction(tx, tx.contribFeatures, tx.contribValues);

    expect(codes).toHaveLength(4);
    expect(codes[0]?.text).toMatch(/6\.2× this cardholder's usual ceiling/);
    expect(codes[1]?.text).toMatch(/4 transactions on this card in the past hour/);
    expect(codes[2]?.text).toMatch(/merchant never used before/i);
    expect(codes[3]?.text).toMatch(/3am/i);

    const combined = codes.map((code) => code.text).join(' ');
    expect(combined).not.toMatch(RAW_FEATURE_PATTERN);
  });

  it('covers the feature catalogue with fixture rows', () => {
    const catalogueFixtures: Array<{ feature: string; tx: DetailTransaction }> = [
      { feature: 'amount', tx: baseFixture({ contribFeatures: ['amount', 'amount', 'amount', 'amount'] }) },
      {
        feature: 'amount_vs_p90',
        tx: baseFixture({ amountVsP90: 2.4, contribFeatures: ['amount_vs_p90', 'amount_vs_p90', 'amount_vs_p90', 'amount_vs_p90'] }),
      },
      {
        feature: 'txn_velocity_1h',
        tx: baseFixture({ txnVelocity1h: 2, contribFeatures: ['txn_velocity_1h', 'txn_velocity_1h', 'txn_velocity_1h', 'txn_velocity_1h'] }),
      },
      {
        feature: 'distinct_mcc_24h',
        tx: baseFixture({ distinctMcc24h: 2, contribFeatures: ['distinct_mcc_24h', 'distinct_mcc_24h', 'distinct_mcc_24h', 'distinct_mcc_24h'] }),
      },
      {
        feature: 'is_new_merchant',
        tx: baseFixture({ isNewMerchant: 1, channel: 'card_present', contribFeatures: ['is_new_merchant', 'is_new_merchant', 'is_new_merchant', 'is_new_merchant'] }),
      },
      {
        feature: 'is_cross_border',
        tx: baseFixture({ isCrossBorder: 1, contribFeatures: ['is_cross_border', 'is_cross_border', 'is_cross_border', 'is_cross_border'] }),
      },
      {
        feature: 'is_card_not_present',
        tx: baseFixture({ channel: 'card_not_present', contribFeatures: ['is_card_not_present', 'is_card_not_present', 'is_card_not_present', 'is_card_not_present'] }),
      },
      {
        feature: 'hour_of_day',
        tx: baseFixture({ hourOfDay: 14, contribFeatures: ['hour_of_day', 'hour_of_day', 'hour_of_day', 'hour_of_day'] }),
      },
      {
        feature: 'account_tenure_days',
        tx: baseFixture({ accountTenureDays: 41, contribFeatures: ['account_tenure_days', 'account_tenure_days', 'account_tenure_days', 'account_tenure_days'] }),
      },
      { feature: 'mcc_grocery', tx: baseFixture({ mccGroup: 'grocery', contribFeatures: ['mcc_grocery', 'mcc_grocery', 'mcc_grocery', 'mcc_grocery'] }) },
      { feature: 'mcc_fuel', tx: baseFixture({ mccGroup: 'fuel', contribFeatures: ['mcc_fuel', 'mcc_fuel', 'mcc_fuel', 'mcc_fuel'] }) },
      { feature: 'mcc_travel', tx: baseFixture({ mccGroup: 'travel', contribFeatures: ['mcc_travel', 'mcc_travel', 'mcc_travel', 'mcc_travel'] }) },
      {
        feature: 'mcc_digital_goods',
        tx: baseFixture({ mccGroup: 'digital_goods', contribFeatures: ['mcc_digital_goods', 'mcc_digital_goods', 'mcc_digital_goods', 'mcc_digital_goods'] }),
      },
      {
        feature: 'mcc_electronics',
        tx: baseFixture({ mccGroup: 'electronics', contribFeatures: ['mcc_electronics', 'mcc_electronics', 'mcc_electronics', 'mcc_electronics'] }),
      },
      {
        feature: 'mcc_gambling',
        tx: baseFixture({ mccGroup: 'gambling', contribFeatures: ['mcc_gambling', 'mcc_gambling', 'mcc_gambling', 'mcc_gambling'] }),
      },
      {
        feature: 'mcc_other',
        tx: baseFixture({ mccGroup: 'other', contribFeatures: ['mcc_other', 'mcc_other', 'mcc_other', 'mcc_other'] }),
      },
    ];

    for (const { feature, tx } of catalogueFixtures) {
      expect(FEATURE_REASON_CATALOGUE[feature]).toBeDefined();
      const codes = reasonCodesForTransaction(tx, tx.contribFeatures, tx.contribValues);
      expect(codes).toHaveLength(4);
      const combined = codes.map((code) => code.text).join(' ');
      expect(combined, feature).not.toMatch(RAW_FEATURE_PATTERN);
      expect(codes.every((code) => code.text.length > 0)).toBe(true);
    }
  });

  it('uses generic copy for unknown features without leaking the raw name', () => {
    const tx = baseFixture({
      contribFeatures: ['V14', 'V14', 'V14', 'V14'],
      contribValues: [0.5, 0.5, 0.5, 0.5],
    });
    const codes = reasonCodesForTransaction(tx, tx.contribFeatures, tx.contribValues);
    expect(codes[0]?.text).toMatch(/unusual pattern/i);
    expect(codes[0]?.text).not.toContain('V14');
  });

  it('leakage gate: 100 seeded detail rows stay free of model internals', () => {
    const datasetPath = path.join(process.cwd(), 'public/data/dataset.json');
    const raw = readFileSync(datasetPath, 'utf8');
    const dataset = parseFullDataset(JSON.parse(raw));
    const indices = seededIndices(100, dataset.detail.length, 42);
    const leaks: string[] = [];

    for (const index of indices) {
      const tx = dataset.detail[index];
      if (tx === undefined) {
        continue;
      }
      const codes = reasonCodesForTransaction(tx, tx.contribFeatures, tx.contribValues);
      expect(codes).toHaveLength(4);

      for (const code of codes) {
        if (RAW_FEATURE_PATTERN.test(code.text)) {
          leaks.push(`${tx.transactionId}: raw feature leak in "${code.text}"`);
        }
        const leakedNumber = contribNumbersLeak(code.text, tx.contribValues);
        if (leakedNumber !== null) {
          leaks.push(`${tx.transactionId}: contribution number "${leakedNumber}" in "${code.text}"`);
        }
      }
    }

    expect(leaks, leaks.join('\n')).toEqual([]);
  });

  it('reads detail rows from the columnar artifact shape', () => {
    const datasetPath = path.join(process.cwd(), 'public/data/dataset.json');
    const raw = readFileSync(datasetPath, 'utf8');
    const dataset = parseFullDataset(JSON.parse(raw));
    const fromHelper = detailRowAt(dataset.detailSample, 0);
    const fromRows = dataset.detail[0];
    expect(fromHelper.transactionId).toBe(fromRows?.transactionId);
    expect(fromHelper.contribFeatures).toHaveLength(4);
  });
});
