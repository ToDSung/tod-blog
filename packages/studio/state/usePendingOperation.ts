import { useState } from 'react';

import { reportFailure } from '@/lib/feedback';

/** Tells when an operation still runs, so that its buttons can be disabled. */
export const usePendingOperation = () => {
  const [pending, setPending] = useState(false);

  const run = (operation: () => Promise<unknown>) => {
    setPending(true);
    reportFailure(operation().finally(() => setPending(false)));
  };

  return { pending, run };
};
