import { act } from '@testing-library/react';

import type { StudioClient } from '@/api/client';
import type { LoadedSnapshot, StudioSnapshot } from '@/api/types';

import { createFakeClient } from '@/test/fake/client';

export const loadedSnapshot = (client: StudioClient): LoadedSnapshot => {
  const snapshot = client.getSnapshot();
  if (snapshot.connection === 'connecting') throw new Error('No data yet');
  return snapshot;
};

/** The same client, with a snapshot that never changes. */
export const withSnapshot = (
  client: StudioClient,
  changes: Partial<LoadedSnapshot>
): StudioClient => {
  const snapshot = { ...loadedSnapshot(client), ...changes };
  return { ...client, getSnapshot: () => snapshot };
};

/** A client whose given operation runs until the test finishes it. */
export const createPendingClient = (
  operation: 'cancelBatch' | 'createBatch' | 'resumeBatch' | 'startEngine'
) => {
  const calls: unknown[][] = [];
  let resolve = () => {};
  const client: StudioClient = {
    ...createFakeClient(),
    [operation]: (...args: unknown[]) => {
      calls.push(args);
      return new Promise<void>(done => {
        resolve = done;
      });
    },
  };
  return { calls, client, finish: () => act(async () => resolve()) };
};

/** A client whose connection the test decides. */
export const createConnectionClient = (
  initial: StudioSnapshot['connection']
) => {
  const client = createFakeClient();
  const listeners = new Set<() => void>();
  const snapshotFor = (
    connection: StudioSnapshot['connection']
  ): StudioSnapshot =>
    connection === 'connecting'
      ? { connection }
      : { ...loadedSnapshot(client), connection };
  let connection = initial;
  let snapshot = snapshotFor(connection);
  const refresh = () => {
    snapshot = snapshotFor(connection);
    listeners.forEach(listener => listener());
  };
  client.subscribe(refresh);
  return {
    client: {
      ...client,
      getSnapshot: () => snapshot,
      subscribe: listener => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      saveBatch: (...args) =>
        connection === 'connected'
          ? client.saveBatch(...args)
          : Promise.reject(new Error('連線中斷')),
    } satisfies StudioClient,
    setConnection: (next: StudioSnapshot['connection']) =>
      act(async () => {
        connection = next;
        refresh();
      }),
  };
};
