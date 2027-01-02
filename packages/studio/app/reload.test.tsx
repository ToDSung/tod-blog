import { act, cleanup, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { StudioClient } from '@/api/client';

import { createConnectionClient, loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { elapse, renderStudio } from '@/test/renderStudio';

const field = (name: string) => screen.getByRole('spinbutton', { name });

const never = () => new Promise<never>(() => {});

/** Edits a field and leaves before the server gets the edit. */
const editAndLeave = async (url: string, name: string, value: string) => {
  const user = renderStudio(url, {
    ...createFakeClient(),
    saveBatch: never,
    saveMenu: never,
  });
  await user.tripleClick(field(name));
  await user.keyboard(value);
  cleanup();
  vi.clearAllTimers();
};

const reopen = (url: string, server?: StudioClient) => {
  const connection = createConnectionClient('connecting', server);
  renderStudio(url, connection.client);
  return connection;
};

describe('an edit right before a reload', () => {
  it('of a batch is restored and saved', async () => {
    const url = '/?batch=lake-valley';
    await editAndLeave(url, '寬', '640');

    const { client, setConnection } = reopen(url);
    await setConnection('connected');

    expect(field('寬')).toHaveValue(640);
    expect(screen.getByText('已儲存')).toBeVisible();
    expect(loadedSnapshot(client).batches[0].settings.width).toBe(640);
    expect(sessionStorage).toHaveLength(0);
  });

  it('of a menu is restored and saved', async () => {
    const url = '/loras?menu=menu-base';
    await editAndLeave(url, 'ink-wash 的權重', '0.9');

    const { client, setConnection } = reopen(url);
    await setConnection('connected');

    expect(field('ink-wash 的權重')).toHaveValue(0.9);
    expect(loadedSnapshot(client).menus[0].items[0].weight).toBe(0.9);
    expect(sessionStorage).toHaveLength(0);
  });

  it('is dropped with a notice when the batch was submitted elsewhere', async () => {
    const url = '/?batch=lake-valley&step=settings';
    await editAndLeave(url, '寬', '640');

    const { client, setConnection } = reopen(url);
    await act(() => client.submitBatch('lake-valley', { work: 'prompts' }));
    await setConnection('connected');
    await elapse(100);

    expect(
      screen.getByText('「湖泊與山谷」已經在別處送出，還沒儲存的修改已捨棄。')
    ).toBeVisible();
    expect(loadedSnapshot(client).batches[0].settings.width).toBe(768);
    expect(sessionStorage).toHaveLength(0);
  });
});

describe('the edits of a batch that the server cleared', () => {
  const clearedClient = () => createFakeClient({ batches: [] });

  it('are dropped after a reload', async () => {
    await editAndLeave('/?batch=lake-valley', '寬', '640');

    const { setConnection } = reopen('/?batch=lake-valley', clearedClient());
    await setConnection('connected');
    await elapse(1000);

    expect(screen.getByText(/^還沒有批次/)).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it('are dropped in a page that stayed open', async () => {
    const { client, setConnection } = createConnectionClient('connected');
    const user = renderStudio('/?batch=lake-valley', client);
    await setConnection('lost');
    await user.tripleClick(field('寬'));
    await user.keyboard('640');
    await elapse(1000);

    await act(() => client.deleteBatch('lake-valley'));
    await setConnection('connected');
    await elapse(1000);

    expect(sessionStorage).toHaveLength(0);
    expect(screen.queryByText(/沒有儲存/)).toBeNull();
    expect(screen.getByRole('button', { name: /^霧中梯田/ })).toHaveAttribute(
      'aria-current',
      'true'
    );
  });
});

describe('the stored copy', () => {
  it.each([
    'not json',
    'null',
    '[1]',
    '"text"',
    '{"lake-valley":null}',
    '{"lake-valley":{"prompts":5}}',
    '{"lake-valley":{"prompts":[{"id":"mine"}]}}',
    '{"lake-valley":{"settings":{"menuIds":null}}}',
    '{"lake-valley":{"settings":{"samplingSeed":{"mode":"fixed"}}}}',
    '{"lake-valley":{"settings":{"secondStage":{"enabled":true}}}}',
    '{"lake-valley":{"settings":{"nothing":1}}}',
  ])('is ignored when it is %s', async text => {
    sessionStorage.setItem('studio-batch-edits', text);
    sessionStorage.setItem('studio-menu-edits', text);

    const { client, setConnection } = reopen('/?batch=lake-valley');
    const before = loadedSnapshot(createFakeClient()).batches[0];
    await setConnection('connected');
    await elapse(1000);

    expect(screen.getByText('已儲存')).toBeVisible();
    expect(loadedSnapshot(client).batches[0]).toEqual(before);
  });

  it('is not needed to edit and save', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const client = createFakeClient();
    const user = renderStudio('/?batch=lake-valley', client);

    await user.tripleClick(field('寬'));
    await user.keyboard('640');
    await elapse(1000);

    expect(screen.getByText('已儲存')).toBeVisible();
    expect(loadedSnapshot(client).batches[0].settings.width).toBe(640);
    vi.restoreAllMocks();
  });
});
