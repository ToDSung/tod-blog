import { act, render, screen } from '@testing-library/react';
import { toast } from '@tod-workspace/ui/components/Toaster';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import RootLayout from '@/app/layout';

it('is dark whatever the system prefers', () => {
  const markup = renderToStaticMarkup(<RootLayout>{null}</RootLayout>);
  const page = new DOMParser().parseFromString(markup, 'text/html');

  expect(page.documentElement.className).toBe('dark');
  expect(page.documentElement.style.colorScheme).toBe('dark');
});

it('shows dark toasts', async () => {
  render(<RootLayout>{null}</RootLayout>, { container: document });

  await act(async () => {
    toast.info('提示');
    await vi.advanceTimersByTimeAsync(100);
  });

  expect(
    screen.getByText('提示').closest('[data-sonner-toaster]')
  ).toHaveAttribute('data-sonner-theme', 'dark');
});
