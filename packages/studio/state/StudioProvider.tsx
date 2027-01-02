'use client';

import {
  createContext,
  useContext,
  useState,
  useSyncExternalStore,
} from 'react';

import type { StudioClient } from '@/api/client';
import type { DraftStore } from '@/state/draftStore';
import type { MenuStore } from '@/state/menuStore';
import type { ReactNode } from 'react';

import { createHttpClient } from '@/api/httpClient';
import { createDraftStore } from '@/state/draftStore';
import { createMenuStore } from '@/state/menuStore';

interface Studio {
  client: StudioClient;
  draftStore: DraftStore;
  menuStore: MenuStore;
}

const StudioContext = createContext<Studio | null>(null);

export const useStudio = () => {
  const studio = useContext(StudioContext);
  if (!studio) throw new Error('useStudio needs a StudioProvider');
  return studio;
};

const useConnection = (client: StudioClient) =>
  useSyncExternalStore(
    client.subscribe,
    client.getSnapshot,
    client.getSnapshot
  );

export const useSnapshot = () => {
  const snapshot = useConnection(useStudio().client);
  if (snapshot.connection === 'connecting') {
    throw new Error('useSnapshot needs data, which StudioProvider waits for');
  }
  return snapshot;
};

export interface StudioProviderProps {
  children: ReactNode;
  createClient?: () => StudioClient;
}

const ConnectedStudio = ({
  children,
  createClient = createHttpClient,
}: StudioProviderProps) => {
  const [studio] = useState<Studio>(() => {
    const client = createClient();
    const menuStore = createMenuStore(client);
    return {
      client,
      menuStore,
      draftStore: createDraftStore(client, menuStore),
    };
  });

  const { connection } = useConnection(studio.client);

  return (
    <StudioContext value={studio}>
      {connection === 'connecting' ? (
        <p
          className='grid h-dvh place-items-center text-sm text-muted-foreground'
          role='status'
        >
          正在連線到 Studio server…
        </p>
      ) : (
        children
      )}
    </StudioContext>
  );
};

const subscribeToNothing = () => () => {};

const StudioProvider = (props: StudioProviderProps) => {
  // The state lives in the browser only, so the prerendered page cannot match it.
  const inBrowser = useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false
  );
  return inBrowser && <ConnectedStudio {...props} />;
};

export default StudioProvider;
