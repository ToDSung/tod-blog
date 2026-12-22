import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { MotionTabsListProps } from '@tod-workspace/ui/motion/MotionTabs';

import MotionTabs, {
  MotionTabsContent,
  MotionTabsList,
  MotionTabsTrigger,
} from '@tod-workspace/ui/motion/MotionTabs';

const tabs = (label: string, variant?: MotionTabsListProps['variant']) => (
  <MotionTabs defaultValue='preview'>
    <MotionTabsList aria-label={label} variant={variant}>
      <MotionTabsTrigger value='preview'>Preview</MotionTabsTrigger>
      <MotionTabsTrigger value='code'>Code</MotionTabsTrigger>
    </MotionTabsList>
    <MotionTabsContent value='preview'>Rendered output</MotionTabsContent>
    <MotionTabsContent value='code'>Source code</MotionTabsContent>
  </MotionTabs>
);

const rectOf = (element: Element) => element.getBoundingClientRect();

const tab = (name: string, list = 'First') =>
  within(screen.getByRole('tablist', { name: list })).getByRole('tab', {
    name,
  });

const indicator = (list = 'First') =>
  screen
    .getByRole('tablist', { name: list })
    .querySelector('[data-slot="motion-tabs-indicator"]')!;

describe('MotionTabs', () => {
  it('fills the active tab with the indicator', () => {
    render(tabs('First'));

    expect(rectOf(indicator()).left).toBeCloseTo(
      rectOf(tab('Preview')).left,
      0
    );
    expect(rectOf(indicator()).width).toBeCloseTo(
      rectOf(tab('Preview')).width,
      0
    );
    expect(rectOf(indicator()).height).toBeCloseTo(
      rectOf(tab('Preview')).height,
      0
    );
  });

  it('slides the indicator over from the previous tab instead of jumping', async () => {
    render(tabs('First'));
    const target = rectOf(tab('Code')).left;

    await userEvent.click(tab('Code'));

    expect(rectOf(indicator()).left).toBeLessThan(target - 1);
    await waitFor(() =>
      expect(rectOf(indicator()).left).toBeCloseTo(target, 0)
    );
  });

  it('keeps the indicator of another tab group in place', async () => {
    render(
      <>
        {tabs('First')}
        {tabs('Second')}
      </>
    );
    const other = rectOf(indicator('Second'));

    await userEvent.click(tab('Code'));

    expect(rectOf(indicator('Second')).left).toBe(other.left);
    expect(rectOf(indicator('Second')).top).toBe(other.top);
    expect(getComputedStyle(indicator('Second')).opacity).toBe('1');
    expect(getComputedStyle(indicator('Second')).visibility).toBe('visible');
    await waitFor(() =>
      expect(rectOf(indicator()).left).toBeCloseTo(rectOf(tab('Code')).left, 0)
    );
    expect(rectOf(indicator('Second')).left).toBe(other.left);
  });

  it('turns the indicator into an underline below the tab in the line variant', () => {
    render(tabs('First', 'line'));
    const active = rectOf(tab('Preview'));
    const underline = rectOf(indicator());

    expect(underline.top).toBeGreaterThan(active.bottom);
    expect(underline.left).toBeGreaterThanOrEqual(active.left);
    expect(underline.right).toBeLessThanOrEqual(active.right);
    expect(underline.width).toBeGreaterThan(active.width - 4);
    expect(underline.height).toBeLessThan(active.height / 2);
  });
});
