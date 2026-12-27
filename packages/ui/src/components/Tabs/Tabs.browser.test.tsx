import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import Tabs, { TabsList, TabsTrigger } from '@tod-workspace/ui/components/Tabs';

const root = document.documentElement;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

describe.each([
  { theme: 'professional', mode: 'light' },
  { theme: 'professional', mode: 'dark' },
  { theme: 'ocean', mode: 'light' },
  { theme: 'ocean', mode: 'dark' },
])('Tabs in $theme $mode', ({ theme, mode }) => {
  it.each(['default', 'line'] as const)(
    'borders the keyboard-focused active tab of the %s list in the ring color',
    async variant => {
      root.setAttribute('data-theme', theme);
      root.classList.toggle('dark', mode === 'dark');
      render(
        <>
          <Tabs defaultValue='preview'>
            <TabsList variant={variant}>
              <TabsTrigger style={{ transition: 'none' }} value='preview'>
                Preview
              </TabsTrigger>
            </TabsList>
          </Tabs>
          <p style={{ borderColor: 'var(--ring)' }}>Ring</p>
        </>
      );
      const tab = screen.getByRole('tab', { name: 'Preview' });

      await userEvent.tab();

      expect(tab).toHaveFocus();
      expect(getComputedStyle(tab).borderColor).toBe(
        getComputedStyle(screen.getByText('Ring')).borderColor
      );
    }
  );
});
