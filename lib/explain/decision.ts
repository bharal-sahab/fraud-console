import { decide, type Decision } from '@/lib/engine/decide';
import type { Policy } from '@/lib/engine/policy';
import { resolveRuleForSegment } from '@/lib/engine/policy';
import { type DetailTransaction, policySegmentIdForTransaction } from '@/lib/data/detailRow';

export function decisionForTransaction(policy: Policy, tx: DetailTransaction): Decision {
  const segmentId = policySegmentIdForTransaction(tx);
  const rule = resolveRuleForSegment(policy, segmentId);
  return decide(tx.score, rule);
}
