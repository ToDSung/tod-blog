import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';

import { createHttpClient } from '@/api/httpClient';
import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { fullMessage, startServer } from '@/test/server';

const DRAWING = 'alpine-lake';

const connect = async () => {
  const server = startServer();
  const client = createHttpClient();
  await server.send(fullMessage(10));
  return { client, server };
};

/** Tells whether the operation has finished, without waiting for it. */
const watch = (operation: Promise<unknown>) => {
  const outcome: { error?: string; result?: unknown; settled: boolean } = {
    settled: false,
  };
  operation.then(
    result => Object.assign(outcome, { result, settled: true }),
    (error: Error) =>
      Object.assign(outcome, { error: error.message, settled: true })
  );
  return outcome;
};

const batchOf = (client: StudioClient, batchId: string) =>
  loadedSnapshot(client).batches.find(({ id }) => id === batchId)!;

describe('the data', () => {
  it('is there after the first message', async () => {
    const server = startServer();
    const client = createHttpClient();
    expect(server.sources.map(({ url }) => url)).toEqual(['/api/events']);
    expect(client.getSnapshot()).toEqual({ connection: 'connecting' });

    await server.send(fullMessage(10));

    expect(client.getSnapshot()).toEqual(loadedSnapshot(createFakeClient()));
  });

  it('changes only in the parts that a message has', async () => {
    const { client, server } = await connect();
    const before = loadedSnapshot(client);

    await server.send({ revision: 11, engine: { state: 'stopped' } });

    const { engine, ...others } = loadedSnapshot(client);
    expect(engine).toEqual({ state: 'stopped' });
    for (const [name, value] of Object.entries(others)) {
      expect(value).toBe(before[name as keyof typeof others]);
    }
  });

  it('stays the same when only the revision grows', async () => {
    const { client, server } = await connect();
    const before = client.getSnapshot();
    const listener = vi.fn();
    client.subscribe(listener);

    await server.send({ revision: 11 });

    expect(client.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it('has the sampling step in the batch that is drawn', async () => {
    const { client, server } = await connect();
    const step = { kind: 'generating', samplingStep: 4, stage: 'second' };
    const progress = { batchId: DRAWING, samplingStep: 4, stage: 'second' };
    const before = loadedSnapshot(client);

    await server.send({ revision: 11, progress });
    expect(batchOf(client, DRAWING).status).toEqual(step);
    expect(batchOf(client, 'lake-valley')).toBe(before.batches[0]);

    await server.send({ revision: 12, queue: [] });
    expect(batchOf(client, DRAWING).status).toEqual(step);

    const { batches } = fullMessage(13);
    const renamed = batches.map(batch =>
      batch.id === 'lake-valley' ? { ...batch, name: '新名稱' } : batch
    );
    await server.send({ revision: 13, batches: renamed });
    expect(batchOf(client, 'lake-valley').name).toBe('新名稱');
    expect(batchOf(client, DRAWING).status).toEqual(step);

    const done = batches.map(batch =>
      batch.id === DRAWING ? { ...batch, status: { kind: 'done' } } : batch
    );
    await server.send({ revision: 14, batches: done, progress: null });
    expect(batchOf(client, DRAWING).status).toEqual({ kind: 'done' });
  });
});

describe('the connection', () => {
  it('keeps the last data while it is lost, and then takes the new data', async () => {
    const { client, server } = await connect();
    const before = loadedSnapshot(client);

    await server.disconnect();
    expect(client.getSnapshot()).toEqual({ ...before, connection: 'lost' });

    await server.send({ ...fullMessage(20), batches: [] });
    expect(client.getSnapshot()).toEqual({
      ...before,
      batches: [],
      connection: 'connected',
    });
    expect(server.sources).toHaveLength(1);
  });

  it('is opened again after a second when the browser gives up', async () => {
    const server = startServer();
    const client = createHttpClient();

    await server.disconnect({ closed: true });
    expect(client.getSnapshot()).toEqual({ connection: 'connecting' });
    await vi.advanceTimersByTimeAsync(900);
    expect(server.sources).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(server.sources).toHaveLength(2);

    await server.send(fullMessage(10));
    expect(loadedSnapshot(client).connection).toBe('connected');
  });
});

describe('a write', () => {
  it('waits for the message with its revision', async () => {
    const { client, server } = await connect();
    const outcome = watch(client.createBatch());

    await server.requests[0].answer({ body: { id: 'mine' }, revision: 12 });
    expect(outcome.settled).toBe(false);
    await server.send({ revision: 11, queue: [] });
    expect(outcome.settled).toBe(false);

    await server.send({ revision: 12, batches: [] });
    expect(outcome).toEqual({ result: 'mine', settled: true });
  });

  it('is done at once when the message came first', async () => {
    const { client, server } = await connect();
    const outcome = watch(client.stopEngine());

    await server.send({ revision: 12 });
    expect(outcome.settled).toBe(false);
    await server.requests[0].answer({ revision: 12 });

    expect(outcome.settled).toBe(true);
  });

  it('waits across a lost connection', async () => {
    const { client, server } = await connect();
    const outcome = watch(client.renameBatch('lake-valley', '新名稱'));

    await server.requests[0].answer({ revision: 12 });
    await server.disconnect();
    expect(outcome.settled).toBe(false);

    await server.send(fullMessage(20));
    expect(outcome.settled).toBe(true);
  });

  const content = { draw: fullMessage(0).menus[0].draw, items: [] };
  const batch = fullMessage(0).batches[0];
  const batchContent = { prompts: batch.prompts, settings: batch.settings };
  const template = { kind: 'user', name: '湖泊', text: '湖' } as const;

  it.each<[string, (client: StudioClient) => Promise<unknown>, unknown?]>([
    ['POST /engine/start', c => c.startEngine('basalt'), { engine: 'basalt' }],
    ['POST /engine/stop', c => c.stopEngine()],
    ['POST /engine/retry', c => c.retryEngine()],
    ['POST /batches/a%2Fb/cancel', c => c.cancelBatch('a/b')],
    ['POST /batches/a%2Fb/continue', c => c.continuePausedBatch('a/b')],
    ['POST /batches/a%2Fb/resume', c => c.resumeBatch('a/b')],
    ['DELETE /batches/a%2Fb', c => c.deleteBatch('a/b')],
    ['DELETE /images/a%2Fb', c => c.deleteImage('a/b')],
    ['PUT /batches/a%2Fb', c => c.saveBatch('a/b', batchContent), batchContent],
    [
      'PUT /batches/a%2Fb/name',
      c => c.renameBatch('a/b', '湖'),
      { name: '湖' },
    ],
    [
      'POST /batches/a%2Fb/submit',
      c => c.submitBatch('a/b', 'images'),
      { work: 'images' },
    ],
    [
      'POST /batches/a%2Fb/prompts/c%3Fd/regenerate',
      c => c.regeneratePrompt('a/b', 'c?d'),
    ],
    ['PUT /templates', c => c.saveTemplate(template), template],
    ['DELETE /menus/a%2Fb', c => c.deleteMenu('a/b')],
    ['PUT /menus/a%2Fb', c => c.saveMenu('a/b', content), content],
    ['PUT /menus/a%2Fb/name', c => c.renameMenu('a/b', '湖'), { name: '湖' }],
    ['PUT /menus/order', c => c.reorderMenus(['b']), { menuIds: ['b'] }],
    ['POST /loras/rescan', c => c.rescanLoras()],
  ])('%s shows its result before it resolves', async (line, run, body) => {
    const { client, server } = await connect();
    const outcome = watch(run(client));

    const [request] = server.requests;
    expect(request.line).toBe(line.replace(' ', ' /api'));
    expect(request.body).toBe(body && JSON.stringify(body));
    expect(request.contentType).toBe(body ? 'application/json' : null);

    await request.answer({ revision: 11 });
    expect(outcome.settled).toBe(false);
    await server.send({ revision: 11 });
    expect(outcome.settled).toBe(true);
  });

  it.each<
    [string, (client: StudioClient) => Promise<unknown>, object, unknown]
  >([
    ['/menus', c => c.createMenu(), { id: 'x' }, 'x'],
    ['/menus/a%2Fb/duplicate', c => c.duplicateMenu('a/b'), { id: 'x' }, 'x'],
    ['/images/a%2Fb/redraw', c => c.redrawImage('a/b'), { id: 'x' }, 'x'],
    [
      '/images/a%2Fb/restore',
      c => c.restoreSettings('a/b'),
      { batchId: 'x', deletedMenuNames: ['湖'] },
      { batchId: 'x', deletedMenuNames: ['湖'] },
    ],
  ])('POST %s gives its answer', async (path, run, body, result) => {
    const { client, server } = await connect();
    const outcome = watch(run(client));

    expect(server.requests[0].line).toBe(`POST /api${path}`);
    await server.requests[0].answer({ body, revision: 11 });
    expect(outcome.settled).toBe(false);
    await server.send({ revision: 11 });
    expect(outcome).toEqual({ result, settled: true });
  });
});

describe('a question', () => {
  it.each<
    [string, (client: StudioClient) => Promise<unknown>, object, unknown]
  >([
    ['GET /engine/output', c => c.readEngineOutput(), ['ready'], ['ready']],
    ['GET /prompt-files', c => c.listPromptFiles(), [], []],
    [
      'GET /prompt-files/0%2Fnotes%2Flake.txt',
      c => c.readPromptFile('0/notes/lake.txt'),
      { text: '湖' },
      '湖',
    ],
    [
      'POST /prompts/preview',
      c =>
        c.previewPrompts({ dynamicSeed: { mode: 'random' }, userPrompt: '{' }),
      { kind: 'invalid', message: '少了 }', position: 0 },
      { kind: 'invalid', message: '少了 }', position: 0 },
    ],
    [
      'POST /references?fileName=%E6%B9%96%26.png',
      c => c.uploadReference(new File(['x'], '湖&.png')),
      { id: 'x', fileName: '湖&.png' },
      { id: 'x', fileName: '湖&.png' },
    ],
  ])('%s waits for no message', async (line, run, body, result) => {
    const { client, server } = await connect();
    const outcome = watch(run(client));

    expect(server.requests[0].line).toBe(line.replace(' ', ' /api'));
    await server.requests[0].answer({ body, revision: 99 });

    expect(outcome).toEqual({ result, settled: true });
  });

  it('sends the picture itself', async () => {
    const { client, server } = await connect();
    const file = new File(['x'], 'lake.png', { type: 'image/png' });

    void client.uploadReference(file);

    expect(server.requests[0].body).toBe(file);
  });
});

describe('an error', () => {
  it('has the text of the server', async () => {
    const { client, server } = await connect();
    const outcome = watch(client.deleteBatch('gone'));

    await server.requests[0].answer({
      body: { message: '找不到這個批次。' },
      revision: 99,
      status: 404,
    });

    expect(outcome).toEqual({ error: '找不到這個批次。', settled: true });
  });

  it('has a text when the answer has none', async () => {
    const { client, server } = await connect();
    const outcome = watch(client.stopEngine());

    await server.requests[0].answer('<html>Bad gateway</html>');

    expect(outcome.error).toBe('Studio server 回應錯誤，狀態碼是 502。');
  });

  it('says that the server cannot be reached', async () => {
    const { client, server } = await connect();
    const outcome = watch(client.stopEngine());

    await server.requests[0].fail();

    expect(outcome.error).toBe('無法連線到 Studio server。');
  });
});

it('shows pictures from the server', async () => {
  const { client } = await connect();

  expect(client.imageUrl('a"/b')).toBe('/api/images/a%22%2Fb');
  expect(client.referenceUrl('a"/b')).toBe('/api/references/a%22%2Fb');
});
