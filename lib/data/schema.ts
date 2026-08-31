import { z } from 'zod';

export const CHANNELS = ['card_present', 'card_not_present'] as const;
export const MCC_GROUPS = [
  'grocery',
  'fuel',
  'travel',
  'digital_goods',
  'electronics',
  'gambling',
  'other',
] as const;
export const AMOUNT_BANDS = ['low', 'mid', 'high'] as const;
export const TENURE_BANDS = ['new', 'established'] as const;

const nonEmptyNumberArray = z.array(z.number().finite()).min(1);

export const segmentSchema = z
  .object({
    id: z.string().min(1),
    channel: z.enum(CHANNELS),
    amountBand: z.enum(AMOUNT_BANDS),
    mccGroup: z.enum(MCC_GROUPS),
    tenureBand: z.enum(TENURE_BANDS),
    n: z.number().int().positive(),
    scores: z.array(z.number().int().min(0).max(999)).min(1),
    cumFraudCount: z.array(z.number().int().nonnegative()).min(1),
    cumLegitCount: z.array(z.number().int().nonnegative()).min(1),
    cumFraudAmount: nonEmptyNumberArray,
    cumLegitAmount: nonEmptyNumberArray,
  })
  .superRefine((seg, ctx) => {
    const len = seg.n;
    const keys = [
      'scores',
      'cumFraudCount',
      'cumLegitCount',
      'cumFraudAmount',
      'cumLegitAmount',
    ] as const;
    for (const key of keys) {
      if (seg[key].length !== len) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${key} length ${seg[key].length} !== n ${len}`,
          path: [key],
        });
      }
    }
  });

export const confusionSchema = z.object({
  tp: z.number().int().nonnegative(),
  fp: z.number().int().nonnegative(),
  tn: z.number().int().nonnegative(),
  fn: z.number().int().nonnegative(),
});

export const modelCardSchema = z.object({
  auc: z.number().finite(),
  prAuc: z.number().finite(),
  baseRate: z.number().finite().nonnegative(),
  featureNames: z.array(z.string().min(1)).min(1),
  coefficients: z.array(z.number().finite()).min(1),
  intercept: z.number().finite(),
  featureMeans: z.array(z.number().finite()).min(1),
  featureStds: z.array(z.number().finite()).min(1),
  confusionAt05: confusionSchema,
  scoreMethod: z.enum(['log_odds', 'percentile_rank']),
  scoreOccupied: z.number().int().min(0).max(1000),
  scoreIqr: z.number().finite().nonnegative(),
  scoreMaxShare: z.number().finite().min(0).max(1),
});

const detailLength = 5000;

export const detailSchema = z
  .object({
    transaction_id: z.array(z.string().min(1)).length(detailLength),
    timestamp: z.array(z.string().min(1)).length(detailLength),
    amount: z.array(z.number().finite()).length(detailLength),
    is_fraud: z.array(z.union([z.literal(0), z.literal(1)])).length(detailLength),
    channel: z.array(z.enum(CHANNELS)).length(detailLength),
    mcc_group: z.array(z.enum(MCC_GROUPS)).length(detailLength),
    account_tenure_days: z.array(z.number().int().nonnegative()).length(detailLength),
    amount_vs_p90: z.array(z.number().finite()).length(detailLength),
    txn_velocity_1h: z.array(z.number().int().nonnegative()).length(detailLength),
    distinct_mcc_24h: z.array(z.number().int().nonnegative()).length(detailLength),
    is_new_merchant: z.array(z.union([z.literal(0), z.literal(1)])).length(detailLength),
    hour_of_day: z.array(z.number().int().min(0).max(23)).length(detailLength),
    is_cross_border: z.array(z.union([z.literal(0), z.literal(1)])).length(detailLength),
    score: z.array(z.number().int().min(0).max(999)).length(detailLength),
    weight: z.array(z.number().finite().positive()).length(detailLength),
    contrib_features: z.array(z.array(z.string().min(1)).length(4)).length(detailLength),
    contrib_values: z.array(z.array(z.number().finite()).length(4)).length(detailLength),
  })
  .strict();

export const datasetSchema = z
  .object({
    version: z.literal(1),
    source: z.enum(['synthetic', 'ulb']),
    seed: z.number().int(),
    nScore: z.number().int().positive(),
    nDetail: z.literal(detailLength),
    nTrain: z.number().int().positive(),
    model: modelCardSchema,
    segments: z.array(segmentSchema).min(1),
    detail: detailSchema,
  })
  .strict()
  .superRefine((ds, ctx) => {
    const segmentRows = ds.segments.reduce((sum, seg) => sum + seg.n, 0);
    if (segmentRows !== ds.nScore) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `segment n sum ${segmentRows} !== nScore ${ds.nScore}`,
        path: ['segments'],
      });
    }
    if (ds.model.featureNames.length !== ds.model.coefficients.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'featureNames and coefficients length mismatch',
        path: ['model', 'coefficients'],
      });
    }
    if (ds.model.featureNames.length !== ds.model.featureMeans.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'featureNames and featureMeans length mismatch',
        path: ['model', 'featureMeans'],
      });
    }
    if (ds.model.featureNames.length !== ds.model.featureStds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'featureNames and featureStds length mismatch',
        path: ['model', 'featureStds'],
      });
    }
  });

export type Dataset = z.infer<typeof datasetSchema>;
export type SegmentArrays = z.infer<typeof segmentSchema>;
export type DetailSample = z.infer<typeof detailSchema>;
export type ModelCard = z.infer<typeof modelCardSchema>;
