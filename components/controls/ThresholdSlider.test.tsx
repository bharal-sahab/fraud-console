import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PolicyControls } from './ThresholdSlider';
import { clampReviewDecline } from '@/store/policyStore';

describe('PolicyControls', () => {
  it('calls decline setter when decline value changes', () => {
    const onDeclineChange = vi.fn();
    render(
      <PolicyControls
        reviewThreshold={400}
        declineThreshold={700}
        bandCounts={{ approve: 1, stepUp: 2, decline: 3 }}
        onReviewChange={vi.fn()}
        onDeclineChange={onDeclineChange}
      />,
    );

    const declineInput = screen.getByRole('spinbutton', { name: 'Decline above' });
    fireEvent.change(declineInput, { target: { value: '750' } });
    fireEvent.blur(declineInput);

    expect(onDeclineChange).toHaveBeenCalledWith(750);
  });

  it('clamps review so it cannot exceed decline', () => {
    const clamped = clampReviewDecline(800, 700);
    expect(clamped.reviewThreshold).toBe(700);
    expect(clamped.declineThreshold).toBe(700);
  });
});
