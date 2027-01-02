'use client';

import Button from '@tod-workspace/ui/components/Button';
import { cn } from 'cn';

import type { Engine, EngineState } from '@/api/types';

import { ENGINE_LABEL, ENGINE_STATE_LABEL } from '@/lib/labels';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { usePendingOperation } from '@/state/usePendingOperation';

const DOT: Record<EngineState['state'], string> = {
  stopped: 'bg-muted-foreground',
  starting: 'bg-warning',
  running: 'bg-tip',
  stopping: 'bg-warning',
  failed: 'bg-destructive',
};

const EngineControls = () => {
  const { client } = useStudio();
  const { engine } = useSnapshot();
  const { pending, run: runOperation } = usePendingOperation();

  const actions: { label: string; run: () => Promise<void> }[] = [];
  const start = (target: Engine) => () => client.startEngine(target);
  if (engine.state === 'stopped') {
    actions.push(
      { label: '啟動 basalt', run: start('basalt') },
      { label: '啟動 ComfyUI', run: start('comfyUi') }
    );
  }
  if (engine.state === 'running') {
    const other = engine.engine === 'basalt' ? 'comfyUi' : 'basalt';
    actions.push({ label: `切換到 ${ENGINE_LABEL[other]}`, run: start(other) });
  }
  if (engine.state === 'failed') {
    actions.push({ label: '重試', run: client.retryEngine });
  }
  if (engine.state !== 'stopped' && engine.state !== 'stopping') {
    actions.push({ label: '停止', run: client.stopEngine });
  }

  return (
    <div className='flex min-w-0 items-center gap-2'>
      <span
        aria-hidden
        className={cn('size-2 shrink-0 rounded-full', DOT[engine.state])}
      />
      <p
        aria-label='引擎狀態'
        className='truncate text-sm font-medium'
        role='status'
        title={engine.state === 'failed' ? engine.reason : undefined}
      >
        {engine.state === 'stopped'
          ? '引擎'
          : `${ENGINE_LABEL[engine.engine]} `}
        {ENGINE_STATE_LABEL[engine.state]}
        {engine.state === 'failed' && `：${engine.reason}`}
      </p>
      {actions.map(({ label, run }) => (
        <Button
          key={label}
          disabled={pending}
          size='sm'
          variant='outline'
          onClick={() => runOperation(run)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
};

export default EngineControls;
