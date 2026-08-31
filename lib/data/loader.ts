import type { SegmentData } from '@/lib/engine/prefix';
import { detailRowsFromSample, type DetailTransaction } from './detailRow';
import { datasetSchema, type DetailSample, type SegmentArrays } from './schema';

export class DatasetLoadError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(`Dataset validation failed at "${field}": ${message}`);
    this.name = 'DatasetLoadError';
    this.field = field;
  }
}

export type LoadedDataset = {
  segments: SegmentData[];
  detail: DetailTransaction[];
  detailSample: DetailSample;
};

function toSegmentData(segment: SegmentArrays): SegmentData {
  return {
    id: segment.id,
    n: segment.n,
    scores: segment.scores,
    cumFraudCount: segment.cumFraudCount,
    cumLegitCount: segment.cumLegitCount,
    cumFraudAmount: segment.cumFraudAmount,
    cumLegitAmount: segment.cumLegitAmount,
  };
}

function parseValidatedDataset(data: unknown): LoadedDataset {
  const result = datasetSchema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.length ? issue.path.join('.') : 'root';
    throw new DatasetLoadError(field, issue?.message ?? 'Invalid dataset');
  }

  return {
    segments: result.data.segments.map(toSegmentData),
    detail: detailRowsFromSample(result.data.detail),
    detailSample: result.data.detail,
  };
}

export function parseDatasetJson(data: unknown): SegmentData[] {
  return parseValidatedDataset(data).segments;
}

export function parseFullDataset(data: unknown): LoadedDataset {
  return parseValidatedDataset(data);
}

export async function loadDataset(): Promise<LoadedDataset> {
  const response = await fetch('/data/dataset.json');
  if (!response.ok) {
    throw new Error(
      `Failed to fetch dataset (${response.status}). Run npm run data:build to generate public/data/dataset.json.`,
    );
  }
  const json: unknown = await response.json();
  return parseFullDataset(json);
}
