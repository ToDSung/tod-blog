import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import Badge from '@tod-workspace/ui/components/Badge';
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

const applyCombination = ({ theme, dark }: (typeof COMBINATIONS)[number]) => {
  if (theme) {
    root.setAttribute('data-theme', theme);
  } else {
    root.removeAttribute('data-theme');
  }
  root.classList.toggle('dark', dark);
};

const colorsInEveryCombination = (readColor: () => string) =>
  new Set(
    COMBINATIONS.map(combination => {
      applyCombination(combination);
      return readColor();
    })
  );

const canvas = document.createElement('canvas');
canvas.width = 1;
canvas.height = 1;
const context = canvas.getContext('2d', { willReadFrequently: true })!;

const luminanceOfLayers = (...colors: string[]) => {
  colors.forEach(color => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
  });
  const [red, green, blue] = Array.from(
    context.getImageData(0, 0, 1, 1).data,
    channel => {
      const value = channel / 255;
      return value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4;
    }
  );
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

const textContrast = (element: Element, surface: Element) => {
  const surfaceColor = getComputedStyle(surface).backgroundColor;
  const { backgroundColor, color } = getComputedStyle(element);
  const background = luminanceOfLayers(surfaceColor, backgroundColor);
  const text = luminanceOfLayers(surfaceColor, backgroundColor, color);
  return (
    (Math.max(background, text) + 0.05) / (Math.min(background, text) + 0.05)
  );
};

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

describe('hover contrast', () => {
  const cases = COMBINATIONS.flatMap(combination =>
    (
      [
        { variant: 'default', surface: 'background' },
        { variant: 'secondary', surface: 'background' },
        { variant: 'destructive', surface: 'background' },
        { variant: 'destructive', surface: 'card' },
      ] as const
    ).flatMap(variantOnSurface =>
      (['Button', 'Badge'] as const).map(component => ({
        ...combination,
        ...variantOnSurface,
        component,
      }))
    )
  );

  it.each(cases)(
    'changes the $variant $component background on hover and keeps its text at 4.5:1 on $surface (theme $theme, dark $dark)',
    async ({ component, surface, variant, ...combination }) => {
      applyCombination(combination);
      render(
        <div style={{ background: `var(--${surface})` }}>
          {component === 'Button' ? (
            <Button style={{ transition: 'none' }} variant={variant}>
              Label
            </Button>
          ) : (
            <Badge asChild style={{ transition: 'none' }} variant={variant}>
              <a href='#label'>Label</a>
            </Badge>
          )}
        </div>
      );
      const element = screen.getByText('Label');

      // The pointer stays where the previous test left it.
      await userEvent.unhover(element);
      expect(element.matches(':hover')).toBe(false);
      const restingBackground = getComputedStyle(element).backgroundColor;

      await userEvent.hover(element);
      expect(element.matches(':hover')).toBe(true);

      expect(getComputedStyle(element).backgroundColor).not.toBe(
        restingBackground
      );
      expect(
        textContrast(element, element.parentElement!)
      ).toBeGreaterThanOrEqual(4.5);
    }
  );
});
