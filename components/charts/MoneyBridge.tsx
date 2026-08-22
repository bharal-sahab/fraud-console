'use client';

import { AxisBottom, AxisLeft } from '@visx/axis';
import { Group } from '@visx/group';
import { scaleBand, scaleLinear } from '@visx/scale';
import { Bar } from '@visx/shape';
import { useMemo } from 'react';
import type { WaterfallStep } from '@/lib/engine/metrics';
import { formatCurrencyFull } from '@/lib/format/currency';
import { formatCount } from '@/lib/format/number';
import type { WaterfallStepCounts } from '@/store/policyStore';
import { waterfallBarGeometry } from './waterfallGeometry';

type MoneyBridgeProps = {
  steps: WaterfallStep[];
  counts: WaterfallStepCounts;
  width: number;
  height: number;
  animate?: boolean;
};

const margin = { top: 16, right: 16, bottom: 48, left: 72 };

function stepCountsForIndex(counts: WaterfallStepCounts, index: number): number {
  switch (index) {
    case 0:
      return counts.noControlsTotal;
    case 1:
      return counts.fraudLossAvoided;
    case 2:
      return counts.falseDeclineCount;
    case 3:
      return counts.stepUpCount;
    case 4:
      return counts.abandonmentCount;
    default:
      return counts.netTotal;
  }
}

export function MoneyBridge({ steps, counts, width, height, animate = true }: MoneyBridgeProps) {
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = Math.max(0, height - margin.top - margin.bottom);

  const geometrySteps = useMemo(
    () => steps.map((step, index) => ({ id: `${index}-${step.label}`, value: step.value })),
    [steps],
  );

  const yDomain = useMemo(() => {
    const values = steps.flatMap((step) => [0, step.value, step.runningTotal]);
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 0);
    const padding = (max - min) * 0.08 || 1;
    return [min - padding, max + padding] as const;
  }, [steps]);

  const xScale = useMemo(
    () =>
      scaleBand<string>({
        domain: geometrySteps.map((step) => step.id),
        range: [0, innerWidth],
        padding: 0.25,
      }),
    [geometrySteps, innerWidth],
  );

  const yScale = useMemo(
    () =>
      scaleLinear<number>({
        domain: [yDomain[0], yDomain[1]],
        range: [innerHeight, 0],
        nice: true,
      }),
    [innerHeight, yDomain],
  );

  const bars = useMemo(() => {
    const xCenter = (index: number): number => {
      const step = geometrySteps[index];
      if (step === undefined) {
        return 0;
      }
      const band = xScale(step.id);
      const bandwidth = xScale.bandwidth();
      return (band ?? 0) + bandwidth / 2;
    };
    return waterfallBarGeometry(geometrySteps, (value) => yScale(value), xCenter);
  }, [geometrySteps, xScale, yScale]);

  const transitionClass = animate ? 'transition-all duration-150 ease-out motion-reduce:transition-none' : '';

  if (innerWidth <= 0 || innerHeight <= 0) {
    return null;
  }

  return (
    <svg width={width} height={height} role="img" aria-label="Money bridge waterfall chart">
      <Group left={margin.left} top={margin.top}>
        <AxisLeft
          scale={yScale}
          stroke="var(--color-hairline)"
          tickStroke="var(--color-hairline)"
          tickLabelProps={() => ({
            fill: 'var(--color-text-muted)',
            fontSize: 11,
            fontFamily: 'var(--font-ibm-plex-mono)',
            textAnchor: 'end',
            dx: -4,
          })}
          tickFormat={(value) => formatCurrencyFull(Number(value))}
        />
        <AxisBottom
          top={innerHeight}
          scale={xScale}
          stroke="var(--color-hairline)"
          tickStroke="var(--color-hairline)"
          tickLabelProps={() => ({
            fill: 'var(--color-text-muted)',
            fontSize: 11,
            fontFamily: 'var(--font-ibm-plex-sans)',
            textAnchor: 'middle',
          })}
          tickFormat={(id) => {
            const index = geometrySteps.findIndex((step) => step.id === id);
            const step = steps[index];
            return step?.label.replace(' ', '\n') ?? '';
          }}
        />

        {bars.map((bar, index) => {
          const step = steps[index];
          if (step === undefined) {
            return null;
          }
          const bandStep = geometrySteps[index];
          if (bandStep === undefined) {
            return null;
          }
          const x = xScale(bandStep.id) ?? 0;
          const barWidth = xScale.bandwidth();
          const fill =
            bar.sign === 'positive'
              ? 'var(--color-positive)'
              : bar.sign === 'negative'
                ? 'url(#waterfall-negative-hatch)'
                : 'var(--color-text-muted)';

          return (
            <g key={bar.id}>
              {bar.connectorToNext !== null ? (
                <line
                  x1={bar.connectorToNext.x1}
                  y1={bar.connectorToNext.y1}
                  x2={bar.connectorToNext.x2}
                  y2={bar.connectorToNext.y2}
                  stroke="var(--color-hairline)"
                  strokeWidth={1}
                  className={transitionClass}
                />
              ) : null}
              <Bar
                x={x}
                y={bar.y}
                width={barWidth}
                height={bar.height}
                fill={fill}
                className={transitionClass}
              >
                <title>
                  {`${step.label}: ${formatCurrencyFull(step.value)} (${formatCount(stepCountsForIndex(counts, index))} txns)`}
                </title>
              </Bar>
            </g>
          );
        })}

        <defs>
          <pattern id="waterfall-negative-hatch" patternUnits="userSpaceOnUse" width={6} height={6}>
            <rect width={6} height={6} fill="var(--color-negative)" fillOpacity={0.35} />
            <path d="M0,6 L6,0" stroke="var(--color-negative)" strokeWidth={1} />
          </pattern>
        </defs>
      </Group>
    </svg>
  );
}
