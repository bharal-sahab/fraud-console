'use client';

import * as Slider from '@radix-ui/react-slider';
import { useCallback, useId, useState } from 'react';

type ThresholdSliderProps = {
  label: string;
  value: number;
  maxAllowed: number;
  minAllowed?: number;
  onChange: (value: number) => void;
  active?: boolean;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function ThresholdSlider({
  label,
  value,
  maxAllowed,
  minAllowed = 0,
  onChange,
  active = false,
}: ThresholdSliderProps) {
  const inputId = useId();
  const [draft, setDraft] = useState<string | null>(null);

  const displayValue = draft ?? String(value);

  const commitValue = useCallback(
    (next: number) => {
      const clamped = clamp(next, minAllowed, maxAllowed);
      setDraft(null);
      onChange(clamped);
    },
    [maxAllowed, minAllowed, onChange],
  );

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      commitValue(value + step);
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const step = event.shiftKey ? 10 : 1;
      commitValue(value - step);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-12 text-text-primary">
          {label}
        </label>
        <input
          id={inputId}
          type="number"
          min={minAllowed}
          max={maxAllowed}
          step={1}
          value={displayValue}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => {
            const parsed = Number(displayValue);
            if (Number.isFinite(parsed)) {
              commitValue(parsed);
            } else {
              setDraft(null);
            }
          }}
          onKeyDown={handleKeyDown}
          className={`w-16 border border-hairline bg-surface-raised px-1.5 py-0.5 text-right font-mono text-12 tabular-nums text-text-primary outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent focus:border-accent ${active ? 'border-accent' : ''}`}
        />
      </div>
      <Slider.Root
        className={`relative flex h-4 w-full touch-none select-none items-center ${active ? 'text-accent' : 'text-text-muted'}`}
        min={minAllowed}
        max={maxAllowed}
        step={1}
        value={[value]}
        onValueChange={(values) => {
          const next = values[0];
          if (next !== undefined) {
            commitValue(next);
          }
        }}
        aria-label={label}
      >
        <Slider.Track className="relative h-1 grow rounded-none bg-hairline">
          <Slider.Range className={`absolute h-full ${active ? 'bg-accent' : 'bg-text-muted'}`} />
        </Slider.Track>
        <Slider.Thumb
          className={`block h-3.5 w-3.5 border border-hairline bg-surface-raised focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent ${active ? 'border-accent bg-accent' : ''}`}
          aria-label={label}
        />
      </Slider.Root>
    </div>
  );
}

type BandCounts = {
  approve: number;
  stepUp: number;
  decline: number;
};

type PolicyControlsProps = {
  reviewThreshold: number;
  declineThreshold: number;
  bandCounts: BandCounts;
  onReviewChange: (value: number) => void;
  onDeclineChange: (value: number) => void;
};

function DecisionSplitRow({
  glyph,
  label,
  count,
  tone,
}: {
  glyph: string;
  label: string;
  count: number;
  tone: 'approve' | 'step-up' | 'decline';
}) {
  const toneClass =
    tone === 'approve' ? 'text-approve' : tone === 'step-up' ? 'text-step-up' : 'text-decline';

  return (
    <div className="flex items-center justify-between text-12">
      <span className={`${toneClass}`}>
        <span aria-hidden="true">{glyph} </span>
        {label}
      </span>
      <span className="font-mono tabular-nums text-text-primary">{count.toLocaleString('en-US')}</span>
    </div>
  );
}

export function PolicyControls({
  reviewThreshold,
  declineThreshold,
  bandCounts,
  onReviewChange,
  onDeclineChange,
}: PolicyControlsProps) {
  return (
    <div className="flex flex-col gap-4">
      <ThresholdSlider
        label="Decline above"
        value={declineThreshold}
        minAllowed={reviewThreshold}
        maxAllowed={999}
        onChange={onDeclineChange}
        active
      />
      <ThresholdSlider
        label="Review above"
        value={reviewThreshold}
        minAllowed={0}
        maxAllowed={declineThreshold}
        onChange={onReviewChange}
      />
      <div className="mt-1 flex flex-col gap-1 border-t border-hairline pt-3">
        <p className="text-12 text-text-muted">Decision split</p>
        <DecisionSplitRow glyph="✓" label="Approve" count={bandCounts.approve} tone="approve" />
        <DecisionSplitRow glyph="?" label="Step-up" count={bandCounts.stepUp} tone="step-up" />
        <DecisionSplitRow glyph="✕" label="Decline" count={bandCounts.decline} tone="decline" />
      </div>
    </div>
  );
}
