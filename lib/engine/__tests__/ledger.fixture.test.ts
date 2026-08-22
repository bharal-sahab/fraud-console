import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSUMPTIONS } from '../assumptions';
import { decide } from '../decide';
import { transactionLedgerValue } from '../economics';
import { evaluatePolicy, buildSegmentFromRows } from '../prefix';
import { evaluateNaive } from '../naive';
import { globalRulePolicy } from '../baselines';

/*
 * Hand-computed 10-transaction fixture (PLAN.md Phase 2).
 * Policy: review=300, decline=700. Assumptions = DEFAULT_ASSUMPTIONS.
 *
 * | # | fraud | amount | score | decision  |
 * |---|-------|--------|-------|-----------|
 * | 1 | 0     | 100    | 100   | APPROVE   |
 * | 2 | 0     | 200    | 200   | APPROVE   |
 * | 3 | 0     | 80     | 400   | STEP_UP   |
 * | 4 | 0     | 40     | 500   | STEP_UP   |
 * | 5 | 0     | 50     | 800   | DECLINE   |
 * | 6 | 0     | 30     | 900   | DECLINE   |
 * | 7 | 1     | 1000   | 50    | APPROVE   |
 * | 8 | 1     | 15     | 450   | STEP_UP   |
 * | 9 | 1     | 500    | 750   | DECLINE   |
 * | 10| 1     | 2000   | 999   | DECLINE   |
 *
 * Ledger arithmetic:
 * 1. G approve: 100 * 0.015 = 1.50
 * 2. G approve: 200 * 0.015 = 3.00
 * 3. G step-up: 0.75*(80*0.015-0.10) + 0.25*(-0.10-2) = 0.825 + (-0.525) = 0.300
 * 4. G step-up: 0.75*(40*0.015-0.10) + 0.25*(-2.10) = 0.375 + (-0.525) = -0.150
 * 5. G decline: -8
 * 6. G decline: -8
 * 7. F approve: -1000 - 25 = -1025
 * 8. F step-up: 0.05*(-15-25-0.10) + 0.95*(-0.10) = -2.005 + (-0.095) = -2.100
 * 9. F decline: 0
 * 10. F decline: 0
 *
 * Expected netValue = 1.50 + 3.00 + 0.300 + (-0.150) + (-8) + (-8) + (-1025) + (-2.100) + 0 + 0
 *                   = -1038.45
 */

const FIXTURE_ROWS = [
  { isFraud: false, amount: 100, score: 100 },
  { isFraud: false, amount: 200, score: 200 },
  { isFraud: false, amount: 80, score: 400 },
  { isFraud: false, amount: 40, score: 500 },
  { isFraud: false, amount: 50, score: 800 },
  { isFraud: false, amount: 30, score: 900 },
  { isFraud: true, amount: 1000, score: 50 },
  { isFraud: true, amount: 15, score: 450 },
  { isFraud: true, amount: 500, score: 750 },
  { isFraud: true, amount: 2000, score: 999 },
] as const;

const policy = globalRulePolicy('fixture', 300, 700);
const segment = buildSegmentFromRows('card_present:mid:grocery:established', [...FIXTURE_ROWS]);

describe('10-transaction ledger fixture', () => {
  it('assigns expected decisions per row', () => {
    const rule = policy.rules[0];
    if (rule === undefined) {
      throw new Error('missing rule');
    }
    const expected: Array<'APPROVE' | 'STEP_UP' | 'DECLINE'> = [
      'APPROVE',
      'APPROVE',
      'STEP_UP',
      'STEP_UP',
      'DECLINE',
      'DECLINE',
      'APPROVE',
      'STEP_UP',
      'DECLINE',
      'DECLINE',
    ];
    for (let i = 0; i < FIXTURE_ROWS.length; i += 1) {
      const row = FIXTURE_ROWS[i];
      if (row === undefined) {
        throw new Error('missing row');
      }
      expect(decide(row.score, rule)).toBe(expected[i]);
    }
  });

  it('computes per-transaction ledger values matching hand arithmetic', () => {
    const rule = policy.rules[0];
    if (rule === undefined) {
      throw new Error('missing rule');
    }
    const expectedValues = [1.5, 3.0, 0.3, -0.15, -8, -8, -1025, -2.1, 0, 0];
    let sum = 0;
    for (let i = 0; i < FIXTURE_ROWS.length; i += 1) {
      const row = FIXTURE_ROWS[i];
      if (row === undefined) {
        throw new Error('missing row');
      }
      const decision = decide(row.score, rule);
      const value = transactionLedgerValue(row.isFraud, row.amount, decision, DEFAULT_ASSUMPTIONS);
      expect(value).toBeCloseTo(expectedValues[i] ?? 0, 10);
      sum += value;
    }
    expect(sum).toBeCloseTo(-1038.45, 10);
  });

  it('prefix-sum evaluatePolicy matches hand-computed netValue -1038.45', () => {
    const metrics = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    expect(metrics.netValue).toBeCloseTo(-1038.45, 10);
  });

  it('naive full-scan matches prefix-sum on netValue', () => {
    const prefix = evaluatePolicy([segment], policy, DEFAULT_ASSUMPTIONS);
    const naive = evaluateNaive(
      FIXTURE_ROWS.map((row) => ({ ...row, segmentId: segment.id })),
      policy,
      DEFAULT_ASSUMPTIONS,
    );
    expect(prefix.netValue).toBeCloseTo(naive.netValue, 10);
    expect(prefix.fraudLoss).toBeCloseTo(naive.fraudLoss, 10);
    expect(prefix.falseDeclineCount).toBe(naive.falseDeclineCount);
    expect(prefix.approvalRate).toBeCloseTo(naive.approvalRate, 10);
  });
});
