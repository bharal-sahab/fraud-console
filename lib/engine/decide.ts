import type { Rule } from './policy';

export type Decision = 'APPROVE' | 'STEP_UP' | 'DECLINE';

export function decide(score: number, rule: Rule): Decision {
  if (score < rule.reviewThreshold) {
    return 'APPROVE';
  }
  if (score < rule.declineThreshold) {
    return 'STEP_UP';
  }
  return 'DECLINE';
}
