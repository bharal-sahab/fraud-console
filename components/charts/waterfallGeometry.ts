export type WaterfallGeometryStep = {
  id: string;
  value: number;
};

export type WaterfallBarGeometry = {
  id: string;
  xIndex: number;
  y: number;
  height: number;
  isAbsolute: boolean;
  sign: 'positive' | 'negative' | 'neutral';
  runningBefore: number;
  runningAfter: number;
  connectorToNext: { x1: number; y1: number; x2: number; y2: number } | null;
};

export function waterfallBarGeometry(
  steps: readonly WaterfallGeometryStep[],
  yScale: (value: number) => number,
  xIndexForStep: (index: number) => number = (index) => index,
): WaterfallBarGeometry[] {
  if (steps.length === 0) {
    return [];
  }

  const bars: WaterfallBarGeometry[] = [];
  let running = 0;

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    if (step === undefined) {
      continue;
    }

    const isFirst = index === 0;
    const isLast = index === steps.length - 1;
    const isAbsolute = isFirst || isLast;

    let runningBefore: number;
    let runningAfter: number;

    if (isAbsolute) {
      runningBefore = 0;
      runningAfter = step.value;
      running = runningAfter;
    } else {
      runningBefore = running;
      runningAfter = running + step.value;
      running = runningAfter;
    }

    const y = yScale(Math.max(runningBefore, runningAfter));
    const height = Math.abs(yScale(runningBefore) - yScale(runningAfter));

    let sign: WaterfallBarGeometry['sign'];
    if (isAbsolute) {
      sign = step.value >= 0 ? 'positive' : 'negative';
    } else if (step.value > 0) {
      sign = 'positive';
    } else if (step.value < 0) {
      sign = 'negative';
    } else {
      sign = 'neutral';
    }

    bars.push({
      id: step.id,
      xIndex: xIndexForStep(index),
      y,
      height,
      isAbsolute,
      sign,
      runningBefore,
      runningAfter,
      connectorToNext: null,
    });
  }

  for (let index = 0; index < bars.length - 1; index += 1) {
    const current = bars[index];
    const next = bars[index + 1];
    if (current === undefined || next === undefined) {
      continue;
    }

    const topY = yScale(Math.max(current.runningBefore, current.runningAfter));
    const nextStartY = yScale(next.isAbsolute ? 0 : next.runningBefore);

    current.connectorToNext = {
      x1: xIndexForStep(index),
      y1: topY,
      x2: xIndexForStep(index + 1),
      y2: nextStartY,
    };
  }

  return bars;
}
