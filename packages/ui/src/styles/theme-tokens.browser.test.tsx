import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import Button from '@tod-workspace/ui/components/Button';
import Callout from '@tod-workspace/ui/composed/Callout';

const root = document.documentElement;

const COMBINATIONS = [
  { theme: null, dark: false },
  { theme: null, dark: true },
  { theme: 'ocean', dark: false },
  { theme: 'ocean', dark: true },
] as const;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

const colorsInEveryCombination = (readColor: () => string) =>
  new Set(
    COMBINATIONS.map(({ theme, dark }) => {
      if (theme) {
        root.setAttribute('data-theme', theme);
      } else {
        root.removeAttribute('data-theme');
      }
      root.classList.toggle('dark', dark);
      return readColor();
    })
  );

describe('theme tokens', () => {
  it('resolves a distinct primary color in every theme x mode combination', () => {
    render(<Button>Theme matrix</Button>);
    const button = screen.getByRole('button', { name: 'Theme matrix' });
    // An immediate computed-style read would return the transition start value.
    button.style.transition = 'none';

    expect(
      colorsInEveryCombination(() => getComputedStyle(button).backgroundColor)
        .size
    ).toBe(4);
  });

  it.each(['info', 'tip', 'warning'] as const)(
    'resolves a distinct %s color in every theme x mode combination',
    variant => {
      render(
        <Callout title='Theme matrix' variant={variant}>
          Body
        </Callout>
      );
      const callout = screen.getByRole('note');

      expect(
        colorsInEveryCombination(
          () => getComputedStyle(callout).backgroundColor
        ).size
      ).toBe(4);
    }
  );
});
