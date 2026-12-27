import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import Checkbox from '@tod-workspace/ui/components/Checkbox';

const root = document.documentElement;

const COMBINATIONS = [
  { theme: 'professional', mode: 'light' },
  { theme: 'professional', mode: 'dark' },
  { theme: 'ocean', mode: 'light' },
  { theme: 'ocean', mode: 'dark' },
];

const borderOf = (name: string) =>
  getComputedStyle(screen.getByRole('checkbox', { name })).borderColor;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

describe('Checkbox', () => {
  it('shows the check icon when checked and the minus icon when indeterminate', () => {
    const { rerender } = render(<Checkbox aria-label='Accept terms' checked />);

    const checkbox = screen.getByRole('checkbox', { name: 'Accept terms' });
    expect(checkbox.querySelector('.lucide-check')).toBeVisible();
    expect(checkbox.querySelector('.lucide-minus')).not.toBeVisible();

    rerender(<Checkbox aria-label='Accept terms' checked='indeterminate' />);

    expect(checkbox.querySelector('.lucide-check')).not.toBeVisible();
    expect(checkbox.querySelector('.lucide-minus')).toBeVisible();
  });

  it.each(COMBINATIONS)(
    'keeps the primary border of a filled box while invalid in $theme $mode',
    ({ theme, mode }) => {
      root.setAttribute('data-theme', theme);
      root.classList.toggle('dark', mode === 'dark');
      render(
        <>
          <Checkbox aria-label='Checked' checked />
          <Checkbox aria-invalid aria-label='Invalid checked' checked />
          <Checkbox
            aria-invalid
            aria-label='Invalid indeterminate'
            checked='indeterminate'
          />
          <Checkbox aria-invalid aria-label='Invalid' />
        </>
      );

      expect(borderOf('Invalid checked')).toBe(borderOf('Checked'));
      expect(borderOf('Invalid indeterminate')).toBe(borderOf('Checked'));
      expect(borderOf('Invalid')).not.toBe(borderOf('Checked'));
    }
  );

  it.each(COMBINATIONS)(
    'borders a focused indeterminate box in the ring color unless it is invalid in $theme $mode',
    async ({ theme, mode }) => {
      root.setAttribute('data-theme', theme);
      root.classList.toggle('dark', mode === 'dark');
      render(
        <>
          <Checkbox
            aria-label='Indeterminate'
            checked='indeterminate'
            style={{ transition: 'none' }}
          />
          <Checkbox
            aria-invalid
            aria-label='Invalid indeterminate'
            checked='indeterminate'
            style={{ transition: 'none' }}
          />
          <p style={{ borderColor: 'var(--ring)' }}>Ring</p>
          <p style={{ borderColor: 'var(--primary)' }}>Primary</p>
        </>
      );
      const colorOf = (text: string) =>
        getComputedStyle(screen.getByText(text)).borderColor;

      await userEvent.tab();
      expect(
        screen.getByRole('checkbox', { name: 'Indeterminate' })
      ).toHaveFocus();
      expect(borderOf('Indeterminate')).toBe(colorOf('Ring'));

      await userEvent.tab();
      expect(
        screen.getByRole('checkbox', { name: 'Invalid indeterminate' })
      ).toHaveFocus();
      expect(borderOf('Invalid indeterminate')).toBe(colorOf('Primary'));
    }
  );
});
