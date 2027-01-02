import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  createPendingClient,
  loadedSnapshot,
  withSnapshot,
} from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { seedBatch } from '@/test/fake/seed';
import { button, elapse, renderStudio } from '@/test/renderStudio';

const engineState = () => screen.getByRole('status', { name: '引擎狀態' });
const createdAt = '2026-12-31T00:00:00Z';

describe('TopBar', () => {
  it('shows each engine state after start and stop', async () => {
    const user = renderStudio(
      '/',
      createFakeClient({ engine: { state: 'stopped' } })
    );
    expect(engineState()).toHaveTextContent('引擎已停止');

    await user.click(button('啟動 basalt'));
    expect(engineState()).toHaveTextContent('basalt 啟動中');
    await elapse(3000);
    expect(engineState()).toHaveTextContent('basalt 執行中');

    await user.click(button('停止'));
    expect(engineState()).toHaveTextContent('basalt 停止中');
    await elapse(3000);
    expect(engineState()).toHaveTextContent('引擎已停止');
  });

  it('shows why an engine failed, and retries', async () => {
    const engine = {
      state: 'failed',
      engine: 'comfyUi',
      reason: '120 秒內沒有就緒',
    } as const;
    const user = renderStudio('/', createFakeClient({ engine }));
    expect(engineState()).toHaveTextContent('ComfyUI 失敗：120 秒內沒有就緒');

    await user.click(button('重試'));

    expect(engineState()).toHaveTextContent('ComfyUI 啟動中');
  });

  it('names the batch that keeps the engine from switching', async () => {
    const client = createFakeClient({
      batches: [
        seedBatch('busy', '高山湖泊', createdAt, {
          kind: 'generating',
          samplingStep: 1,
          stage: 'first',
        }),
      ],
    });
    const user = renderStudio('/', client);

    await user.click(button('切換到 basalt'));
    await elapse(100);

    expect(screen.getByText(/「高山湖泊」正在使用 ComfyUI/)).toBeVisible();
    expect(engineState()).toHaveTextContent('ComfyUI 執行中');
  });

  const renderPaused = (seconds: number, url = '/') => {
    const since = new Date(Date.now() - seconds * 1000).toISOString();
    const status = { kind: 'paused', since, work: 'images' } as const;
    const batches = [
      seedBatch('paused', '雪原黃昏', createdAt, status, { prompts: 4 }),
    ];
    return renderStudio(url, createFakeClient({ batches }));
  };

  it.each(['/', '/loras'])(
    'offers two choices on %s once a pause passes 60 seconds',
    async url => {
      renderPaused(58, url);
      const warning = screen.getByRole('alert');
      expect(warning).toHaveTextContent('「雪原黃昏」已暫停');
      expect(within(warning).queryByRole('button')).toBeNull();

      await elapse(4000);

      expect(
        within(warning)
          .getAllByRole('button')
          .map(element => element.textContent)
      ).toEqual(['仍要繼續', '停止引擎']);
    }
  );

  it('continues a paused batch', async () => {
    const user = renderPaused(90);

    await user.click(button('仍要繼續'));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/正在畫第 1 張/)).toBeVisible();
  });

  it('interrupts the paused batch when the engine is stopped', async () => {
    const user = renderPaused(90);

    await user.click(button('停止引擎'));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('繼續批次')).toBeVisible();
  });

  it('shows the five resource readings', () => {
    renderStudio();

    const readings = within(screen.getByLabelText('資源'));
    const labels = readings.getAllByRole('term').map(term => term.textContent);
    const values = readings
      .getAllByRole('definition')
      .map(definition => definition.textContent);
    expect(labels).toEqual([
      '可用 RAM',
      '可用 commit',
      '可用 VRAM',
      'GPU',
      'GPU 溫度',
    ]);
    expect(values).toEqual([
      '1.1 GiB，低於警戒值',
      '6.9 GiB',
      '1.3 GiB',
      '87%',
      '68°C',
    ]);
  });

  it('warns about a low value also when no batch is paused', () => {
    const client = createFakeClient({ batches: [] });
    const { resources } = loadedSnapshot(client);
    const commit = { availableMib: 1900, warnBelowMib: 2048 };
    renderStudio(
      '/',
      withSnapshot(client, { resources: { ...resources, commit } })
    );

    expect(screen.getByRole('alert')).toHaveTextContent(
      /^可用 commit 剩 1,900 MiB，低於警戒值 2,048 MiB。$/
    );
    expect(screen.getByText('1.9 GiB')).toHaveTextContent('低於警戒值');
  });

  it('shows a dash for a value that cannot be read, and no warning', () => {
    const client = createFakeClient({ batches: [] });
    const resources = {
      ram: { availableMib: null, warnBelowMib: 1280 },
      commit: { availableMib: null, warnBelowMib: 2048 },
      vram: { availableMib: null },
      gpu: { usagePercent: null, temperatureC: null },
    };
    renderStudio('/', withSnapshot(client, { resources }));

    const values = within(screen.getByLabelText('資源'))
      .getAllByRole('definition')
      .map(definition => definition.textContent);
    expect(values).toEqual(['—', '—', '—', '—', '—']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('accepts one engine operation at a time', async () => {
    const { calls, client, finish } = createPendingClient('startEngine');
    const user = renderStudio('/', client);

    await user.click(button('切換到 basalt'));
    expect(button('切換到 basalt')).toBeDisabled();
    expect(button('停止')).toBeDisabled();

    await finish();
    expect(calls).toHaveLength(1);
    expect(button('停止')).toBeEnabled();
  });

  it('opens the last 200 lines of output', async () => {
    const user = renderStudio();

    await user.click(button('引擎輸出'));
    await elapse(0);

    const log = screen.getByRole('log', { name: '最後 200 行輸出' });
    expect(log.textContent?.split('\n')).toHaveLength(200);
  });
});
