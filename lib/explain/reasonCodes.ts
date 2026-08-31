import type { DetailTransaction } from '@/lib/data/detailRow';
import { reasonTextForFeature, type ReasonDirection } from './catalogue';

export type ReasonCode = {
  text: string;
  direction: ReasonDirection;
};

export function reasonCodesForTransaction(
  tx: DetailTransaction,
  contribFeatures: readonly [string, string, string, string],
  contribValues: readonly [number, number, number, number],
): ReasonCode[] {
  return contribFeatures.map((feature, index) => {
    const contribution = contribValues[index] ?? 0;
    const direction: ReasonDirection = contribution >= 0 ? 'raised' : 'lowered';
    return {
      text: reasonTextForFeature(feature, tx),
      direction,
    };
  });
}
