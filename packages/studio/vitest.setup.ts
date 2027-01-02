import '@testing-library/jest-dom/vitest';

import { cleanup, render } from '@testing-library/react';
import { toast } from '@tod-workspace/ui/components/Toaster';
import { afterEach, beforeEach, vi } from 'vitest';

vi.mock('next/navigation', () => import('./test/navigation'));
vi.mock('next/link', () => import('./test/link'));

// jsdom has no layout, so it has no scrolling either.
Element.prototype.scrollIntoView = () => {};

// Testing Library only advances fake timers that it recognizes as Jest's.
vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
});

afterEach(async ({ signal }) => {
  // Sonner keeps its toasts outside React, so they would reach the next test.
  toast.dismiss();
  vi.useRealTimers();
  if (!signal.aborted) return;
  // A test that timed out leaves `act` open, and React renders nothing until it ends.
  cleanup();
  await vi.waitUntil(
    () => render('ready').container.textContent === 'ready',
    5000
  );
});
