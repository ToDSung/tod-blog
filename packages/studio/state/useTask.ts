import { useCallback, useEffect, useRef, useState } from 'react';

interface TaskState {
  /** Why the last run failed. */
  error: string | null;
  running: boolean;
}

const IDLE: TaskState = { error: null, running: false };

/** Only the newest run reports. Cancelling or unmounting drops its result. */
export const useTask = (onUnmountWhileRunning?: () => void) => {
  const [state, setState] = useState(IDLE);
  const current = useRef<symbol>(null);

  useEffect(
    () => () => {
      if (current.current) onUnmountWhileRunning?.();
      current.current = null;
    },
    [onUnmountWhileRunning]
  );

  const cancel = useCallback(() => {
    current.current = null;
    setState(IDLE);
  }, []);

  const run = useCallback(
    async <T>(
      operation: () => Promise<T>,
      onResult: (result: T) => void
    ): Promise<void> => {
      const id = Symbol();
      current.current = id;
      setState({ error: null, running: true });
      const outcome = await operation().then(
        result => ({ error: null, report: () => onResult(result) }),
        (failure: Error) => ({ error: failure.message, report: () => {} })
      );
      if (current.current !== id) return;
      current.current = null;
      setState({ error: outcome.error, running: false });
      outcome.report();
    },
    []
  );

  return { ...state, cancel, run };
};

export type Task = ReturnType<typeof useTask>;
