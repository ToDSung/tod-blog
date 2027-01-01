import '@testing-library/jest-dom/vitest';

import { toast } from '@tod-workspace/ui/components/Toaster';
import { afterEach, beforeEach, vi } from 'vitest';

vi.mock('next/navigation', () => import('./test/navigation'));
vi.mock('next/link', () => import('./test/link'));

// Testing Library only advances fake timers that it recognizes as Jest's.
vi.stubGlobal('jest', { advanceTimersByTime: vi.advanceTimersByTime });

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  // Sonner keeps its toasts outside React, so they would reach the next test.
  toast.dismiss();
  vi.useRealTimers();
});
