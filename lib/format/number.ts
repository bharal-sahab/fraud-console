const countFormatter = new Intl.NumberFormat('en-US');

export function formatCount(value: number): string {
  return countFormatter.format(Math.round(value));
}

export function formatPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatBps(value: number): string {
  return `${Math.round(value)} bps`;
}

export function formatConfrontation(value: number): string {
  if (!Number.isFinite(value)) {
    return '∞';
  }
  return value.toFixed(1);
}

export type DeltaDirection = 'up' | 'down' | 'flat';

export function deltaDirection(value: number): DeltaDirection {
  if (value > 0) {
    return 'up';
  }
  if (value < 0) {
    return 'down';
  }
  return 'flat';
}

/** Signed delta with ▲/▼ prefix for display. */
export function formatDeltaPrefix(value: number): string {
  const direction = deltaDirection(value);
  if (direction === 'flat') {
    return '0';
  }
  const glyph = direction === 'up' ? '▲' : '▼';
  return `${glyph} ${Math.abs(value)}`;
}

export function formatPercentDelta(value: number): string {
  const direction = deltaDirection(value);
  if (direction === 'flat') {
    return '0.0 pp';
  }
  const glyph = direction === 'up' ? '▲' : '▼';
  return `${glyph} ${(Math.abs(value) * 100).toFixed(1)} pp`;
}
