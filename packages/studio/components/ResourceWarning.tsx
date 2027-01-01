'use client';

import Alert from '@tod-workspace/ui/components/Alert';
import Button from '@tod-workspace/ui/components/Button';
import { useSyncExternalStore } from 'react';

import type { Batch } from '@/api/types';

import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { usePendingOperation } from '@/state/usePendingOperation';

const LONG_PAUSE_MS = 60_000;

const subscribeToSeconds = (listener: () => void) => {
  const timer = setInterval(listener, 1000);
  return () => clearInterval(timer);
};

const pausedBatch = (batches: Batch[]) => {
  for (const { id, name, status } of batches) {
    if (status.kind === 'paused') return { id, name, since: status.since };
  }
  return null;
};

const ResourceWarning = () => {
  const { client } = useStudio();
  const { batches, resources } = useSnapshot();
  const { pending, run } = usePendingOperation();
  const paused = pausedBatch(batches);
  const isLongPause = () =>
    paused !== null && Date.now() - Date.parse(paused.since) > LONG_PAUSE_MS;
  const longPause = useSyncExternalStore(
    subscribeToSeconds,
    isLongPause,
    isLongPause
  );

  const low = [
    { label: '可用 RAM', ...resources.ram },
    { label: '可用 commit', ...resources.commit },
  ].filter(({ availableMib, warnBelowMib }) => availableMib < warnBelowMib);
  if (low.length === 0 && !paused) return null;

  return (
    <div className='shrink-0 px-5 pb-3'>
      <Alert className='flex min-h-11 items-center gap-2.5 bg-warning/10 px-3.5 py-1.5 ring-warning/45'>
        <p className='min-w-0 flex-1 text-pretty'>
          {low.map(({ availableMib, label, warnBelowMib }) => (
            <span key={label} className='font-medium text-warning'>
              {`${label} 剩 ${availableMib.toLocaleString()} MiB，低於警戒值 ${warnBelowMib.toLocaleString()} MiB。`}
            </span>
          ))}
          {paused &&
            `「${paused.name}」已暫停${longPause ? '超過 60 秒' : ''}，數值回到警戒值以上並維持 10 秒後自動繼續。`}
        </p>
        {paused && longPause && (
          <>
            <Button
              disabled={pending}
              variant='outline'
              onClick={() => run(() => client.continuePausedBatch(paused.id))}
            >
              仍要繼續
            </Button>
            <Button disabled={pending} onClick={() => run(client.stopEngine)}>
              停止引擎
            </Button>
          </>
        )}
      </Alert>
    </div>
  );
};

export default ResourceWarning;
