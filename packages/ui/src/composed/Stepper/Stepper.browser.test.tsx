import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cdp, userEvent } from 'vitest/browser';

import type {} from '@vitest/browser-playwright';

import Stepper, { StepperItem } from '@tod-workspace/ui/composed/Stepper';
import { textContrast } from '@tod-workspace/ui/styles/textContrast';

const root = document.documentElement;

const step = (label: string) => screen.getByText(label);

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

describe.each([
  { theme: 'professional', mode: 'light' },
  { theme: 'professional', mode: 'dark' },
  { theme: 'ocean', mode: 'light' },
  { theme: 'ocean', mode: 'dark' },
])('Stepper in $theme $mode', ({ theme, mode }) => {
  beforeEach(() => {
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', mode === 'dark');
  });

  it.each([
    { state: 'current', current: true },
    { state: 'other', current: false },
  ])(
    'keeps the label and number of the $state step at 4.5:1, hovered or not',
    async ({ current }) => {
      render(
        <Stepper aria-label='Checkout'>
          <StepperItem current={current} style={{ transition: 'none' }}>
            Shipping
          </StepperItem>
        </Stepper>
      );
      const item = step('Shipping');
      const number = item.querySelector('[data-slot="stepper-item-number"]')!;
      const contrasts = () => [
        textContrast(item, document.body),
        textContrast(number, document.body, item),
      ];

      // The pointer stays where the previous test left it.
      await userEvent.unhover(item);
      const resting = contrasts();
      await userEvent.hover(item);
      const hovered = contrasts();

      expect(item.matches(':hover')).toBe(true);
      expect(Math.min(...resting, ...hovered)).toBeGreaterThanOrEqual(4.5);
    }
  );
});

describe('Stepper layout', () => {
  it('names each step by its number and label', async () => {
    render(
      <Stepper aria-label='Checkout'>
        <StepperItem>Cart</StepperItem>
        <StepperItem>Shipping</StepperItem>
      </Stepper>
    );

    const { frameTree } = await cdp().send('Page.getFrameTree');
    const trees = await Promise.all(
      [frameTree, ...(frameTree.childFrames ?? [])].map(({ frame }) =>
        cdp().send('Accessibility.getFullAXTree', { frameId: frame.id })
      )
    );
    const names = trees
      .flatMap(({ nodes }) => nodes)
      .filter(({ role }) => role?.value === 'button')
      .map(({ name }) => name?.value);

    expect(names).toEqual(['1 Cart', '2 Shipping']);
  });

  it('keeps the steps on one line when they fit', () => {
    render(
      <div style={{ width: 600 }}>
        <Stepper aria-label='Checkout'>
          <StepperItem>Cart</StepperItem>
          <StepperItem>Shipping</StepperItem>
        </Stepper>
      </div>
    );

    expect(step('Shipping').getBoundingClientRect().top).toBe(
      step('Cart').getBoundingClientRect().top
    );
  });

  it('wraps the steps that do not fit on one line', () => {
    render(
      <div style={{ width: 150 }}>
        <Stepper aria-label='Checkout'>
          <StepperItem>Cart</StepperItem>
          <StepperItem>Shipping</StepperItem>
        </Stepper>
      </div>
    );

    expect(step('Shipping').getBoundingClientRect().top).toBeGreaterThanOrEqual(
      step('Cart').getBoundingClientRect().bottom
    );
  });
});
