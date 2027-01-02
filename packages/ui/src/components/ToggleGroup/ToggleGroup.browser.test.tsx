import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';

const root = document.documentElement;

const item = (name: string) => screen.getByRole('button', { name });
const styleOf = (name: string) => getComputedStyle(item(name));
const heightOf = (element: Element) => element.getBoundingClientRect().height;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

describe.each([
  { theme: 'professional', mode: 'light' },
  { theme: 'professional', mode: 'dark' },
  { theme: 'ocean', mode: 'light' },
  { theme: 'ocean', mode: 'dark' },
])('ToggleGroup in $theme $mode', ({ theme, mode }) => {
  beforeEach(() => {
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', mode === 'dark');
  });

  it.each([
    { variant: 'default', state: 'selected' },
    { variant: 'default', state: 'unselected' },
    { variant: 'outline', state: 'selected' },
    { variant: 'outline', state: 'unselected' },
  ] as const)(
    'borders the keyboard-focused $state $variant item in the ring color',
    async ({ variant, state }) => {
      render(
        <>
          <ToggleGroup
            defaultValue={state === 'selected' ? ['design'] : []}
            type='multiple'
            variant={variant}
          >
            <ToggleGroupItem style={{ transition: 'none' }} value='design'>
              Design
            </ToggleGroupItem>
          </ToggleGroup>
          <p style={{ borderColor: 'var(--ring)' }}>Ring</p>
        </>
      );

      await userEvent.tab();

      expect(item('Design')).toHaveFocus();
      expect(styleOf('Design').borderColor).toBe(
        getComputedStyle(screen.getByText('Ring')).borderColor
      );
    }
  );

  it.each([
    {
      variant: 'default',
      background:
        mode === 'dark'
          ? 'color-mix(in oklab, var(--input) 30%, transparent)'
          : 'var(--background)',
      color: 'var(--foreground)',
    },
    {
      variant: 'outline',
      background: 'var(--primary)',
      color: 'var(--primary-foreground)',
    },
  ] as const)(
    'fills the selected $variant item with its own colors',
    async ({ background, color, variant }) => {
      render(
        <>
          <ToggleGroup
            defaultValue={['design']}
            type='multiple'
            variant={variant}
          >
            <ToggleGroupItem style={{ transition: 'none' }} value='design'>
              Design
            </ToggleGroupItem>
          </ToggleGroup>
          <p style={{ background, color }}>Expected</p>
        </>
      );
      // The pointer stays where the previous test left it.
      await userEvent.unhover(item('Design'));

      const expected = getComputedStyle(screen.getByText('Expected'));
      expect(styleOf('Design').backgroundColor).toBe(expected.backgroundColor);
      expect(styleOf('Design').color).toBe(expected.color);
    }
  );

  it('shifts the fill of a selected outline item on hover without falling back to the unselected hover', async () => {
    render(
      <ToggleGroup defaultValue={['design']} type='multiple' variant='outline'>
        <ToggleGroupItem style={{ transition: 'none' }} value='design'>
          Design
        </ToggleGroupItem>
        <ToggleGroupItem style={{ transition: 'none' }} value='marketing'>
          Marketing
        </ToggleGroupItem>
      </ToggleGroup>
    );

    await userEvent.hover(item('Marketing'));
    const unselectedHover = styleOf('Marketing').backgroundColor;
    const resting = styleOf('Design').backgroundColor;
    await userEvent.hover(item('Design'));

    expect(item('Design').matches(':hover')).toBe(true);
    expect(styleOf('Design').backgroundColor).not.toBe(resting);
    expect(styleOf('Design').backgroundColor).not.toBe(unselectedHover);
  });
});

describe('ToggleGroup layout', () => {
  it.each(['default', 'outline'] as const)(
    'passes the root size down to the %s items',
    variant => {
      render(
        <>
          {(['sm', 'md', 'lg'] as const).map(size => (
            <ToggleGroup
              key={size}
              size={size}
              type='multiple'
              variant={variant}
            >
              <ToggleGroupItem value={size}>{size}</ToggleGroupItem>
            </ToggleGroup>
          ))}
        </>
      );

      expect(heightOf(item('sm'))).toBeLessThan(heightOf(item('md')));
      expect(heightOf(item('md'))).toBeLessThan(heightOf(item('lg')));
    }
  );

  it('wraps outline items that do not fit on one line', () => {
    render(
      <div style={{ width: 150 }}>
        <ToggleGroup type='multiple' variant='outline'>
          <ToggleGroupItem value='design'>Design</ToggleGroupItem>
          <ToggleGroupItem value='marketing'>Marketing</ToggleGroupItem>
        </ToggleGroup>
      </div>
    );

    expect(
      item('Marketing').getBoundingClientRect().top
    ).toBeGreaterThanOrEqual(item('Design').getBoundingClientRect().bottom);
  });
});
