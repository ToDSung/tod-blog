import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Toaster from '@tod-workspace/ui/components/Toaster';
import { usePathname } from 'next/navigation';
import { vi } from 'vitest';

import type { StudioClient } from '@/api/client';
import type { ReactNode } from 'react';

import LorasPage from '@/app/loras/page';
import BatchesPage from '@/app/page';
import TopBar from '@/components/TopBar';
import StudioProvider from '@/state/StudioProvider';
import { createFakeClient } from '@/test/fake/client';

const Screen = () =>
  usePathname() === '/loras' ? <LorasPage /> : <BatchesPage />;

export const renderStudio = (
  url = '/',
  client: StudioClient = createFakeClient(),
  probe?: ReactNode
) => {
  window.history.replaceState(null, '', url);
  render(
    <>
      <StudioProvider createClient={() => client}>
        <TopBar />
        <Screen />
        {probe}
      </StudioProvider>
      <Toaster theme='dark' />
    </>
  );
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
};

export const elapse = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

export const button = (name: string) => screen.getByRole('button', { name });

/** Selects the picture and opens its record in the images step. */
export const openDetails = (place = 1) =>
  fireEvent.click(button(`第 ${place} 張的詳細資料`));

export const currentStep = () =>
  screen
    .getAllByRole('button')
    .find(element => element.getAttribute('aria-current') === 'step')
    ?.textContent;
