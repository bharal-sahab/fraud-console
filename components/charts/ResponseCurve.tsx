'use client';

import { AxisBottom, AxisLeft, AxisRight } from '@visx/axis';
import { Group } from '@visx/group';
import { scaleLinear } from '@visx/scale';
import { Line, LinePath } from '@visx/shape';
import { memo, useMemo } from 'react';
import { formatCurrencyHeadline } from '@/lib/format/currency';
import type { ResponseCurvePoint } from '@/store/policyStore';

type ResponseCurveProps = {
  series: ResponseCurvePoint[];
  currentDeclineThreshold: number;
  valueOptimalThreshold: number;
  width: number;
  height: number;
  animate?: boolean;
};

type Scale = ReturnType<typeof scaleLinear<number>>;

const margin = { top: 12, right: 56, bottom: 40, left: 56 };

function markerX(threshold: number, xScale: Scale): number {
  return xScale(threshold) ?? 0;
}

const tickLabelMuted = {
  fill: 'var(--color-text-muted)',
  fontSize: 11,
  fontFamily: 'var(--font-ibm-plex-mono)',
} as const;

const StaticResponseLayers = memo(function StaticResponseLayers({
  series,
  innerWidth,
  mainHeight,
  subHeight,
  subGap,
  xScale,
  yNetScale,
  yCostScale,
  optimalX,
}: {
  series: ResponseCurvePoint[];
  innerWidth: number;
  mainHeight: number;
  subHeight: number;
  subGap: number;
  xScale: Scale;
  yNetScale: Scale;
  yCostScale: Scale;
  optimalX: number;
}) {
  return (
    <>
      <text x={0} y={-2} className="fill-text-muted text-[11px] uppercase tracking-[0.08em]">
        Net value
      </text>
      <AxisLeft
        scale={yNetScale}
        stroke="var(--color-hairline)"
        tickStroke="var(--color-hairline)"
        tickLabelProps={() => ({
          ...tickLabelMuted,
          textAnchor: 'end',
          dx: -4,
        })}
        tickFormat={(value) => formatCurrencyHeadline(Number(value))}
      />
      <LinePath
        data={series}
        x={(point) => xScale(point.threshold)}
        y={(point) => yNetScale(point.netValue)}
        stroke="var(--color-text-primary)"
        strokeWidth={1.5}
      />
      <Line
        from={{ x: optimalX, y: 0 }}
        to={{ x: optimalX, y: mainHeight }}
        stroke="var(--color-text-muted)"
        strokeWidth={1}
        strokeDasharray="4 3"
      />

      <Group top={mainHeight + subGap}>
        <text x={0} y={-2} className="fill-text-muted text-[11px] uppercase tracking-[0.08em]">
          Fraud loss · False decline cost
        </text>
        <AxisLeft
          scale={yCostScale}
          stroke="var(--color-hairline)"
          tickStroke="var(--color-hairline)"
          tickLabelProps={() => ({
            ...tickLabelMuted,
            textAnchor: 'end',
            dx: -4,
          })}
          tickFormat={(value) => formatCurrencyHeadline(Number(value))}
        />
        <AxisRight
          left={innerWidth}
          scale={yCostScale}
          stroke="var(--color-hairline)"
          tickStroke="var(--color-hairline)"
          tickLabelProps={() => ({
            ...tickLabelMuted,
            textAnchor: 'start',
            dx: 4,
          })}
          tickFormat={(value) => formatCurrencyHeadline(Number(value))}
        />
        <LinePath
          data={series}
          x={(point) => xScale(point.threshold)}
          y={(point) => yCostScale(point.fraudLoss)}
          stroke="var(--color-decline)"
          strokeWidth={1}
        />
        <LinePath
          data={series}
          x={(point) => xScale(point.threshold)}
          y={(point) => yCostScale(point.falseDeclineCost)}
          stroke="var(--color-step-up)"
          strokeWidth={1}
          strokeDasharray="3 2"
        />
        <AxisBottom
          top={subHeight}
          scale={xScale}
          stroke="var(--color-hairline)"
          tickStroke="var(--color-hairline)"
          tickLabelProps={() => ({
            ...tickLabelMuted,
            textAnchor: 'middle',
          })}
          tickFormat={(value) => String(Math.round(Number(value)))}
        />
      </Group>
    </>
  );
});

export function ResponseCurve({
  series,
  currentDeclineThreshold,
  valueOptimalThreshold,
  width,
  height,
  animate = true,
}: ResponseCurveProps) {
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const mainHeight = Math.max(0, (height - margin.top - margin.bottom) * 0.62);
  const subHeight = Math.max(0, (height - margin.top - margin.bottom) * 0.28);
  const subGap = Math.max(0, (height - margin.top - margin.bottom) - mainHeight - subHeight);

  const xScale = useMemo(
    () =>
      scaleLinear<number>({
        domain: [0, 999],
        range: [0, innerWidth],
      }),
    [innerWidth],
  );

  const netDomain = useMemo(() => {
    const values = series.map((point) => point.netValue);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const pad = (max - min) * 0.08 || 1;
    return [min - pad, max + pad] as const;
  }, [series]);

  const costDomain = useMemo(() => {
    const values = series.flatMap((point) => [point.fraudLoss, point.falseDeclineCost]);
    const max = Math.max(...values, 1);
    return [0, max * 1.08] as const;
  }, [series]);

  const yNetScale = useMemo(
    () =>
      scaleLinear<number>({
        domain: [netDomain[0], netDomain[1]],
        range: [mainHeight, 0],
        nice: true,
      }),
    [mainHeight, netDomain],
  );

  const yCostScale = useMemo(
    () =>
      scaleLinear<number>({
        domain: [costDomain[0], costDomain[1]],
        range: [subHeight, 0],
        nice: true,
      }),
    [subHeight, costDomain],
  );

  const transitionClass = animate ? 'transition-all duration-150 ease-out motion-reduce:transition-none' : '';

  if (innerWidth <= 0 || mainHeight <= 0) {
    return null;
  }

  const currentX = markerX(currentDeclineThreshold, xScale);
  const optimalX = markerX(valueOptimalThreshold, xScale);

  return (
    <svg width={width} height={height} role="img" aria-label="Threshold response curve">
      <Group left={margin.left} top={margin.top}>
        <StaticResponseLayers
          series={series}
          innerWidth={innerWidth}
          mainHeight={mainHeight}
          subHeight={subHeight}
          subGap={subGap}
          xScale={xScale}
          yNetScale={yNetScale}
          yCostScale={yCostScale}
          optimalX={optimalX}
        />
        <Line
          from={{ x: currentX, y: 0 }}
          to={{ x: currentX, y: mainHeight }}
          stroke="var(--color-accent)"
          strokeWidth={1.5}
          strokeDasharray="none"
          className={transitionClass}
        />
      </Group>
    </svg>
  );
}
