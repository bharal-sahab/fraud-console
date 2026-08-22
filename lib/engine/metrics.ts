import type { Assumptions } from './assumptions';
import {
  approveBandLedger,
  declineBandLedger,
  totalBandLedger,
  type BandTotals,
} from './economics';
import type { BandBreakdown } from './economics';

export type PolicyMetrics = {
  netValue: number;
  fraudLoss: number;
  fraudLossBps: number;
  approvedVolume: number;
  falseDeclineCost: number;
  falseDeclineCount: number;
  approvalRate: number;
  confrontation: number;
  fraudDetectionRateByValue: number;
  fraudDetectionRateByCount: number;
  precisionAtDecline: number;
  stepUpRate: number;
  expectedAbandonmentCount: number;
  bands: BandBreakdown;
  stepUpOpsCostTotal: number;
  abandonmentCostTotal: number;
  fraudLossAvoided: number;
};

export function computeMetrics(bands: BandBreakdown, assumptions: Assumptions): PolicyMetrics {
  const { approve, stepUp, decline } = bands;
  const { stepUpCompletionLegit, stepUpCompletionFraud, stepUpOpsCost, abandonmentRelationshipCost } =
    assumptions;

  const netValue = totalBandLedger(approve, stepUp, decline, assumptions);

  const fraudLoss =
    approve.fraudAmount + stepUpCompletionFraud * stepUp.fraudAmount;

  const approvedVolume =
    approve.legitAmount +
    stepUpCompletionLegit * stepUp.legitAmount +
    approve.fraudAmount +
    stepUpCompletionFraud * stepUp.fraudAmount;

  const fraudLossBps = approvedVolume > 0 ? (fraudLoss / approvedVolume) * 10000 : 0;

  const falseDeclineCount = decline.legitCount;
  const falseDeclineCost = declineBandLedger(decline, assumptions);

  const totalLegit = approve.legitCount + stepUp.legitCount + decline.legitCount;
  const approvalRate = totalLegit > 0 ? approve.legitCount / totalLegit : 0;

  const trueDeclineCount = decline.fraudCount;
  let confrontation: number;
  if (trueDeclineCount === 0) {
    confrontation = falseDeclineCount > 0 ? Number.POSITIVE_INFINITY : 0;
  } else {
    confrontation = falseDeclineCount / trueDeclineCount;
  }

  const totalFraudAmount =
    approve.fraudAmount + stepUp.fraudAmount + decline.fraudAmount;
  const totalFraudCount = approve.fraudCount + stepUp.fraudCount + decline.fraudCount;
  const fraudPreventedAmount = decline.fraudAmount + stepUp.fraudAmount;
  const fraudPreventedCount = decline.fraudCount + stepUp.fraudCount;

  const fraudDetectionRateByValue =
    totalFraudAmount > 0 ? fraudPreventedAmount / totalFraudAmount : 0;
  const fraudDetectionRateByCount =
    totalFraudCount > 0 ? fraudPreventedCount / totalFraudCount : 0;

  const declinedTotal = decline.fraudCount + decline.legitCount;
  const precisionAtDecline = declinedTotal > 0 ? decline.fraudCount / declinedTotal : 0;

  const stepUpRate = totalLegit > 0 ? stepUp.legitCount / totalLegit : 0;

  const expectedAbandonmentCount = (1 - stepUpCompletionLegit) * stepUp.legitCount;

  const stepUpOpsCostTotal = (stepUp.legitCount + stepUp.fraudCount) * stepUpOpsCost;
  const abandonmentCostTotal =
    (1 - stepUpCompletionLegit) * stepUp.legitCount * abandonmentRelationshipCost;

  const noControlsFraudLedgerCost =
    totalFraudAmount + totalFraudCount * assumptions.disputeOpsCost;
  const currentFraudLedgerCost =
    approve.fraudAmount +
    approve.fraudCount * assumptions.disputeOpsCost +
    stepUpCompletionFraud *
      (stepUp.fraudAmount + stepUp.fraudCount * assumptions.disputeOpsCost) +
    (1 - stepUpCompletionFraud) * stepUp.fraudCount * stepUpOpsCost;
  const fraudLossAvoided = noControlsFraudLedgerCost - currentFraudLedgerCost;

  return {
    netValue,
    fraudLoss,
    fraudLossBps,
    approvedVolume,
    falseDeclineCost,
    falseDeclineCount,
    approvalRate,
    confrontation,
    fraudDetectionRateByValue,
    fraudDetectionRateByCount,
    precisionAtDecline,
    stepUpRate,
    expectedAbandonmentCount,
    bands,
    stepUpOpsCostTotal,
    abandonmentCostTotal,
    fraudLossAvoided,
  };
}

export type WaterfallStep = {
  label: string;
  value: number;
  runningTotal: number;
};

export function computeWaterfall(
  noControlsNetValue: number,
  current: PolicyMetrics,
): WaterfallStep[] {
  const steps: WaterfallStep[] = [];
  let running = noControlsNetValue;

  steps.push({ label: 'No-controls baseline', value: noControlsNetValue, runningTotal: running });

  running += current.fraudLossAvoided;
  steps.push({ label: 'Fraud loss avoided', value: current.fraudLossAvoided, runningTotal: running });

  running += current.falseDeclineCost;
  steps.push({
    label: 'False decline cost',
    value: current.falseDeclineCost,
    runningTotal: running,
  });

  const stepUpOpsValue = -current.stepUpOpsCostTotal;
  running += stepUpOpsValue;
  steps.push({
    label: 'Step-up ops cost',
    value: stepUpOpsValue,
    runningTotal: running,
  });

  // Four named floating steps must walk to netValue without overwriting the last bar.
  // Step-up interchange and mixed outcomes are not fully in ops+abandonment magnitudes,
  // so this bar is the residual that includes abandonmentCostTotal.
  const abandonmentValue =
    current.netValue -
    noControlsNetValue -
    current.fraudLossAvoided -
    current.falseDeclineCost -
    stepUpOpsValue;
  running += abandonmentValue;
  steps.push({
    label: 'Abandonment cost',
    value: abandonmentValue,
    runningTotal: running,
  });

  steps.push({ label: 'Net policy value', value: running, runningTotal: running });

  return steps;
}

export type MetricDelta = {
  netValue: number;
  fraudLoss: number;
  fraudLossBps: number;
  falseDeclineCost: number;
  falseDeclineCount: number;
  approvalRate: number;
  confrontation: number;
};

export function metricDelta(current: PolicyMetrics, baseline: PolicyMetrics): MetricDelta {
  return {
    netValue: current.netValue - baseline.netValue,
    fraudLoss: current.fraudLoss - baseline.fraudLoss,
    fraudLossBps: current.fraudLossBps - baseline.fraudLossBps,
    falseDeclineCost: current.falseDeclineCost - baseline.falseDeclineCost,
    falseDeclineCount: current.falseDeclineCount - baseline.falseDeclineCount,
    approvalRate: current.approvalRate - baseline.approvalRate,
    confrontation: current.confrontation - baseline.confrontation,
  };
}

export function noControlsExpectedNetValue(
  totalLegitAmount: number,
  totalFraudAmount: number,
  fraudCount: number,
  assumptions: Assumptions,
): number {
  return (
    totalLegitAmount * assumptions.interchangeRate -
    totalFraudAmount -
    fraudCount * assumptions.disputeOpsCost
  );
}

/** Sum approve-band ledger only — used for sanity checks. */
export function approveOnlyNetValue(approve: BandTotals, assumptions: Assumptions): number {
  return approveBandLedger(approve, assumptions);
}
