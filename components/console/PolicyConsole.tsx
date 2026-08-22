'use client';

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { PolicyControls } from '@/components/controls/ThresholdSlider';
import { MoneyBridge } from '@/components/charts/MoneyBridge';
import { ResponseCurve } from '@/components/charts/ResponseCurve';
import { HeadlineStrip } from '@/components/metrics/HeadlineStrip';
import { loadDataset, DatasetLoadError } from '@/lib/data/loader';
import type { BaselineKind } from '@/lib/engine/baselines';
import { usePolicyStore } from '@/store/policyStore';
import { SegmentPolicyTable } from '@/components/tables/SegmentPolicyTable';
import { SaveScenario } from '@/components/scenarios/SaveScenario';
import { CompareScenarios } from '@/components/scenarios/CompareScenarios';
import { AppShell } from '@/components/layout/AppShell';

function useContainerSize<T extends HTMLElement>() {
  const [element, setElement] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (element === null) {
      return;
    }

    const applySize = (width: number, height: number) => {
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };

    applySize(element.clientWidth, element.clientHeight);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry === undefined) {
        return;
      }
      applySize(entry.contentRect.width, entry.contentRect.height);
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return { ref: setElement, size };
}

const BASELINE_OPTIONS: { value: BaselineKind; label: string }[] = [
  { value: 'no_controls', label: 'No controls' },
  { value: 'naive', label: 'Naive 500' },
  { value: 'value_optimal', label: 'Value optimal' },
  { value: 'current', label: 'Current policy' },
];

function ChartFrame({ children, minHeight }: { children: ReactNode; minHeight: number }) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden" style={{ minHeight }}>
      {children}
    </div>
  );
}

export function PolicyConsole() {
  const [loadState, setLoadState] = useState<
    { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready' }
  >({ status: 'loading' });

  const initializeSegments = usePolicyStore((state) => state.initializeSegments);
  const reviewThreshold = usePolicyStore((state) => state.reviewThreshold);
  const declineThreshold = usePolicyStore((state) => state.declineThreshold);
  const baselineKind = usePolicyStore((state) => state.baselineKind);
  const current = usePolicyStore((state) => state.current);
  const delta = usePolicyStore((state) => state.delta);
  const waterfall = usePolicyStore((state) => state.waterfall);
  const waterfallCounts = usePolicyStore((state) => state.waterfallCounts);
  const precomputed = usePolicyStore((state) => state.precomputed);
  const policyName = usePolicyStore((state) => state.policyName);
  const policyMode = usePolicyStore((state) => state.policyMode);
  const segmentRows = usePolicyStore((state) => state.segmentRows);
  const uniformAtSlidersDelta = usePolicyStore((state) => state.uniformAtSlidersDelta);
  const setPolicyName = usePolicyStore((state) => state.setPolicyName);
  const setReviewThreshold = usePolicyStore((state) => state.setReviewThreshold);
  const setDeclineThreshold = usePolicyStore((state) => state.setDeclineThreshold);
  const setBaselineKind = usePolicyStore((state) => state.setBaselineKind);

  const bridgeContainer = useContainerSize<HTMLDivElement>();
  const curveContainer = useContainerSize<HTMLDivElement>();

  useLayoutEffect(() => {
    if (typeof performance === 'undefined') {
      return;
    }
    if (performance.getEntriesByName('policy-update-start').length === 0) {
      return;
    }
    performance.mark('policy-update-end');
    try {
      performance.measure('policy-update', 'policy-update-start', 'policy-update-end');
    } catch {
      return;
    }
    performance.clearMarks('policy-update-start');
    performance.clearMarks('policy-update-end');
  });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const segments = await loadDataset();
        if (!cancelled) {
          initializeSegments(segments);
          setLoadState({ status: 'ready' });
        }
      } catch (error) {
        if (cancelled) {
          return;
        }
        if (error instanceof DatasetLoadError) {
          setLoadState({
            status: 'error',
            message: `Dataset field "${error.field}" is invalid. Rebuild with npm run data:build.`,
          });
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : 'Failed to load dataset. Run npm run data:build and reload.';
        setLoadState({ status: 'error', message });
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [initializeSegments]);

  const baselineSelector = (
    <label className="flex items-center gap-2 text-12 text-text-primary">
      <span className="text-text-muted">Baseline</span>
      <select
        value={baselineKind}
        onChange={(event) => setBaselineKind(event.target.value as BaselineKind)}
        className="border border-hairline bg-surface-raised px-2 py-1 font-mono text-12 text-text-primary outline-none focus:border-accent"
        aria-label="Baseline selector"
      >
        {BASELINE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );

  const bandCounts =
    current === null
      ? { approve: 0, stepUp: 0, decline: 0 }
      : {
          approve: current.bands.approve.legitCount + current.bands.approve.fraudCount,
          stepUp: current.bands.stepUp.legitCount + current.bands.stepUp.fraudCount,
          decline: current.bands.decline.legitCount + current.bands.decline.fraudCount,
        };

  const policyNameInput = (
    <label className="flex items-center gap-2 text-12 text-text-primary">
      <span className="text-text-muted">Policy name</span>
      <input
        type="text"
        value={policyName}
        onChange={(event) => setPolicyName(event.target.value)}
        className="w-40 border border-hairline bg-surface-raised px-2 py-1 text-12 text-text-primary outline-none focus:border-accent"
        aria-label="Policy name"
      />
    </label>
  );

  if (loadState.status === 'loading') {
    return (
      <AppShell
        policyName={policyNameInput}
        baselineSelector={baselineSelector}
        saveScenario={<SaveScenario />}
        compareScenarios={<CompareScenarios />}
        policyControls={<p className="text-12 text-text-muted">Loading dataset…</p>}
        headlineMetrics={<p className="text-12 text-text-muted">Loading metrics…</p>}
      />
    );
  }

  if (loadState.status === 'error') {
    return (
      <AppShell
        policyName={policyNameInput}
        baselineSelector={baselineSelector}
        saveScenario={<SaveScenario />}
        compareScenarios={<CompareScenarios />}
        policyControls={
          <p className="text-12 text-decline" role="alert">
            {loadState.message}
          </p>
        }
        headlineMetrics={
          <p className="text-12 text-text-muted" role="alert">
            Metrics unavailable until the dataset loads successfully.
          </p>
        }
      />
    );
  }

  if (
    current === null ||
    delta === null ||
    waterfall === null ||
    waterfallCounts === null ||
    precomputed === null ||
    segmentRows === null
  ) {
    return (
      <AppShell
        policyName={policyNameInput}
        baselineSelector={baselineSelector}
        saveScenario={<SaveScenario />}
        compareScenarios={<CompareScenarios />}
        policyControls={<p className="text-12 text-text-muted">Initializing policy…</p>}
      />
    );
  }

  return (
    <AppShell
      policyName={policyNameInput}
      baselineSelector={baselineSelector}
      saveScenario={<SaveScenario />}
      compareScenarios={<CompareScenarios />}
      policyControls={
        <PolicyControls
          reviewThreshold={reviewThreshold}
          declineThreshold={declineThreshold}
          bandCounts={bandCounts}
          onReviewChange={setReviewThreshold}
          onDeclineChange={setDeclineThreshold}
        />
      }
      headlineMetrics={<HeadlineStrip metrics={current} delta={delta} />}
      moneyBridge={
        <ChartFrame minHeight={240}>
          <div ref={bridgeContainer.ref} className="h-full min-h-[240px] w-full">
            {bridgeContainer.size.width > 0 ? (
              <MoneyBridge
                steps={waterfall}
                counts={waterfallCounts}
                width={bridgeContainer.size.width}
                height={Math.max(240, bridgeContainer.size.height)}
              />
            ) : null}
          </div>
        </ChartFrame>
      }
      responseCurve={
        <ChartFrame minHeight={220}>
          <div ref={curveContainer.ref} className="h-full min-h-[220px] w-full">
            {curveContainer.size.width > 0 ? (
              <ResponseCurve
                series={precomputed.responseCurve}
                currentDeclineThreshold={declineThreshold}
                valueOptimalThreshold={precomputed.valueOptimalThreshold}
                width={curveContainer.size.width}
                height={Math.max(220, curveContainer.size.height)}
              />
            ) : null}
          </div>
        </ChartFrame>
      }
      segmentPolicyTable={
        <SegmentPolicyTable
          rows={segmentRows}
          policyMode={policyMode}
          reviewThreshold={reviewThreshold}
          declineThreshold={declineThreshold}
          segmentationUnlock={precomputed.segmentationUnlock}
          uniformAtSlidersDelta={uniformAtSlidersDelta}
        />
      }
    />
  );
}
