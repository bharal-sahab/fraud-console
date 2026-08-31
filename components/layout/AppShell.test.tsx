import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';

describe('AppShell', () => {
  it('renders the three-zone console landmarks', () => {
    render(<AppShell />);

    expect(screen.getByRole('link', { name: 'Skip to decision workspace' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Fraud decisioning console' })).toBeTruthy();
    expect(screen.getByRole('banner', { name: 'Policy bar' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Policy controls' })).toBeTruthy();
    expect(screen.getByRole('main', { name: 'Decision workspace' })).toBeTruthy();
    expect(screen.getByRole('complementary', { name: 'Inspection' })).toBeTruthy();

    expect(screen.getByRole('region', { name: 'Headline metrics' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'The money bridge' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Threshold response' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Segment policy' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Transaction inspector' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Declined customer sample' })).toBeTruthy();
  });
});
