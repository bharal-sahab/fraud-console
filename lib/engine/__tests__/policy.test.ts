import { describe, expect, it } from 'vitest';
import { assertValidRule, resolveRuleForSegment, ruleMatchesSegment, ruleSpecificity } from '../policy';
import type { Policy } from '../policy';

describe('policy rule resolution', () => {
  it('global has specificity 0', () => {
    expect(ruleSpecificity('global')).toBe(0);
  });

  it('atomic segment id specificity equals colon count', () => {
    expect(ruleSpecificity('card_present:mid:grocery:established')).toBe(4);
  });

  it('prefix segment id matches atomic segments', () => {
    expect(ruleMatchesSegment('card_present', 'card_present:mid:grocery:established')).toBe(true);
    expect(ruleMatchesSegment('card_present:mid', 'card_present:mid:grocery:established')).toBe(true);
    expect(ruleMatchesSegment('card_not_present', 'card_present:mid:grocery:established')).toBe(
      false,
    );
  });

  it('picks the most specific matching rule', () => {
    const policy: Policy = {
      name: 'segmented',
      rules: [
        { segmentId: 'global', reviewThreshold: 0, declineThreshold: 999 },
        { segmentId: 'card_present', reviewThreshold: 100, declineThreshold: 800 },
        { segmentId: 'card_present:mid', reviewThreshold: 200, declineThreshold: 700 },
      ],
    };
    const rule = resolveRuleForSegment(policy, 'card_present:mid:grocery:established');
    expect(rule.segmentId).toBe('card_present:mid');
    expect(rule.reviewThreshold).toBe(200);
  });

  it('throws on ambiguous tie', () => {
    const policy: Policy = {
      name: 'ambiguous',
      rules: [
        { segmentId: 'card_present:mid:grocery:established', reviewThreshold: 100, declineThreshold: 500 },
        { segmentId: 'card_present:mid:grocery:established', reviewThreshold: 200, declineThreshold: 600 },
      ],
    };
    expect(() => resolveRuleForSegment(policy, 'card_present:mid:grocery:established')).toThrow(
      /Ambiguous/,
    );
  });

  it('throws when no rule matches segment', () => {
    const policy: Policy = {
      name: 'narrow',
      rules: [{ segmentId: 'card_not_present', reviewThreshold: 0, declineThreshold: 999 }],
    };
    expect(() => resolveRuleForSegment(policy, 'card_present:mid:grocery:established')).toThrow(
      /No rule matches/,
    );
  });

  it('validates threshold bounds', () => {
    expect(() =>
      assertValidRule({ segmentId: 'global', reviewThreshold: -1, declineThreshold: 0 }),
    ).toThrow(/reviewThreshold/);
    expect(() =>
      assertValidRule({ segmentId: 'global', reviewThreshold: 0, declineThreshold: 1000 }),
    ).toThrow(/declineThreshold/);
  });
});
