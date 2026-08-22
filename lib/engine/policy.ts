import { SCORE_MAX, SCORE_MIN } from './score';

export type Rule = {
  segmentId: string;
  reviewThreshold: number;
  declineThreshold: number;
};

export type Policy = {
  name: string;
  rules: Rule[];
};

export function assertValidRule(rule: Rule): void {
  if (rule.reviewThreshold < SCORE_MIN || rule.reviewThreshold > SCORE_MAX) {
    throw new Error(
      `reviewThreshold ${rule.reviewThreshold} outside [${SCORE_MIN}, ${SCORE_MAX}]`,
    );
  }
  if (rule.declineThreshold < SCORE_MIN || rule.declineThreshold > SCORE_MAX) {
    throw new Error(
      `declineThreshold ${rule.declineThreshold} outside [${SCORE_MIN}, ${SCORE_MAX}]`,
    );
  }
  if (rule.reviewThreshold > rule.declineThreshold) {
    throw new Error(
      `reviewThreshold ${rule.reviewThreshold} exceeds declineThreshold ${rule.declineThreshold}`,
    );
  }
}

export function ruleSpecificity(segmentId: string): number {
  if (segmentId === 'global') {
    return 0;
  }
  return segmentId.split(':').length;
}

export function ruleMatchesSegment(ruleSegmentId: string, atomicSegmentId: string): boolean {
  if (ruleSegmentId === 'global') {
    return true;
  }
  return (
    atomicSegmentId === ruleSegmentId || atomicSegmentId.startsWith(`${ruleSegmentId}:`)
  );
}

export function resolveRuleForSegment(policy: Policy, atomicSegmentId: string): Rule {
  const matching = policy.rules.filter((rule) => ruleMatchesSegment(rule.segmentId, atomicSegmentId));
  if (matching.length === 0) {
    throw new Error(`No rule matches segment ${atomicSegmentId}`);
  }

  const maxSpecificity = Math.max(...matching.map((rule) => ruleSpecificity(rule.segmentId)));
  const best = matching.filter((rule) => ruleSpecificity(rule.segmentId) === maxSpecificity);
  if (best.length > 1) {
    throw new Error(`Ambiguous rule match for segment ${atomicSegmentId}`);
  }

  const resolved = best[0];
  if (resolved === undefined) {
    throw new Error(`No rule resolved for segment ${atomicSegmentId}`);
  }
  return resolved;
}
