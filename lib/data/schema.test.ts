import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { datasetSchema } from './schema';

const ARTIFACT = path.resolve(process.cwd(), 'public/data/dataset.json');

describe('dataset artifact', () => {
  it('exists and matches the Zod schema', () => {
    expect(existsSync(ARTIFACT), `missing ${ARTIFACT} — run npm run data:build`).toBe(true);

    const raw: unknown = JSON.parse(readFileSync(ARTIFACT, 'utf8'));
    const parsed = datasetSchema.safeParse(raw);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const where = first?.path.join('.') ?? '(root)';
      const message = first?.message ?? parsed.error.message;
      throw new Error(`dataset.json failed Zod at ${where}: ${message}`);
    }

    expect(parsed.data.nScore).toBe(250_000);
    expect(parsed.data.segments).toHaveLength(6);
    for (const segment of parsed.data.segments) {
      expect(segment.id.split(':')).toHaveLength(2);
    }
    expect(parsed.data.nDetail).toBe(5_000);
    expect(parsed.data.model.auc).toBeGreaterThanOrEqual(0.88);
    expect(parsed.data.model.auc).toBeLessThanOrEqual(0.94);
    expect(parsed.data.model.baseRate).toBeGreaterThanOrEqual(0.003);
    expect(parsed.data.model.baseRate).toBeLessThanOrEqual(0.004);
    expect(parsed.data.model.scoreOccupied).toBeGreaterThanOrEqual(400);
    expect(parsed.data.model.scoreIqr).toBeGreaterThanOrEqual(100);
    expect(parsed.data.model.scoreMaxShare).toBeLessThanOrEqual(0.05);
  });
});
