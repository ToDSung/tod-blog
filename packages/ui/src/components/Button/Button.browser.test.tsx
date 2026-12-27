import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import type { ButtonProps } from '@tod-workspace/ui/components/Button';

import Button from '@tod-workspace/ui/components/Button';

const root = document.documentElement;

const openButton = (props?: ButtonProps) => (
  <>
    <Button style={{ transition: 'none' }} variant='outline' {...props}>
      Open
    </Button>
    <p style={{ borderColor: 'var(--ring)' }}>Ring</p>
  </>
);

const button = () => screen.getByRole('button', { name: 'Open' });
const backgroundOf = (element: Element) =>
  getComputedStyle(element).backgroundColor;
const borderOf = (element: Element) => getComputedStyle(element).borderColor;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

describe.each([
  { theme: 'professional', mode: 'light' },
  { theme: 'professional', mode: 'dark' },
  { theme: 'ocean', mode: 'light' },
  { theme: 'ocean', mode: 'dark' },
])('Button in $theme $mode', ({ theme, mode }) => {
  beforeEach(() => {
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', mode === 'dark');
  });

  it('borders the keyboard-focused outline button in the ring color', async () => {
    render(openButton());

    await userEvent.tab();

    expect(button()).toHaveFocus();
    expect(borderOf(button())).toBe(borderOf(screen.getByText('Ring')));
  });

  it('keeps the invalid border of an outline button while focused', async () => {
    render(openButton({ 'aria-invalid': true }));
    const invalidBorder = borderOf(button());

    await userEvent.tab();

    expect(button()).toHaveFocus();
    expect(borderOf(button())).toBe(invalidBorder);
    expect(invalidBorder).not.toBe(borderOf(screen.getByText('Ring')));
  });

  it.each(['outline', 'secondary'] as const)(
    'fills the expanded %s button like the hovered one',
    async variant => {
      const { rerender } = render(openButton({ variant }));
      // The pointer stays where the previous test left it.
      await userEvent.unhover(button());
      const resting = backgroundOf(button());

      await userEvent.hover(button());
      const hovered = backgroundOf(button());

      await userEvent.unhover(button());
      rerender(openButton({ 'aria-expanded': true, variant }));

      expect(backgroundOf(button())).toBe(hovered);
      expect(hovered).not.toBe(resting);
    }
  );

  it('keeps the background of an expanded ghost button on hover', async () => {
    render(openButton({ 'aria-expanded': true, variant: 'ghost' }));
    // The pointer stays where the previous test left it.
    await userEvent.unhover(button());
    const expanded = backgroundOf(button());

    await userEvent.hover(button());

    expect(button().matches(':hover')).toBe(true);
    expect(backgroundOf(button())).toBe(expanded);
  });
});
