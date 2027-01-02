import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createFakeClient } from '@/test/fake/client';
import { button, elapse, renderStudio } from '@/test/renderStudio';

const SAVED = '已存成新批次的預設值';

const width = () => screen.getByRole('spinbutton', { name: '寬' });

const enterWidth = async (
  user: ReturnType<typeof renderStudio>,
  value: string
) => {
  await user.tripleClick(width());
  await user.keyboard(value);
};

const saveDefaults = async (user: ReturnType<typeof renderStudio>) => {
  await user.click(button('存成新批次的預設值'));
  await elapse(0);
};

describe('DefaultsAction', () => {
  it('saves the latest edits first, and new batches start with them', async () => {
    const user = renderStudio('/?batch=lake-valley');
    await enterWidth(user, '640');

    await saveDefaults(user);
    expect(screen.getByText(SAVED)).toBeVisible();
    await user.click(button('新批次'));
    await elapse(0);

    expect(window.location.search).toContain('batch-new');
    expect(width()).toHaveValue(640);
  });

  it('saves the settings of a batch that is drawn', async () => {
    const client = createFakeClient();
    const saveAsDefaults = vi.fn(client.saveAsDefaults);
    const saveBatch = vi.fn(client.saveBatch);
    const user = renderStudio('/?batch=alpine-lake&step=settings', {
      ...client,
      saveAsDefaults,
      saveBatch,
    });

    await saveDefaults(user);

    expect(screen.getByText(SAVED)).toBeVisible();
    expect(saveAsDefaults.mock.calls).toEqual([['alpine-lake']]);
    expect(saveBatch).not.toHaveBeenCalled();
  });

  it('refuses an invalid text until it is corrected', async () => {
    const client = createFakeClient();
    const saveAsDefaults = vi.fn(client.saveAsDefaults);
    const user = renderStudio('/?batch=lake-valley', {
      ...client,
      saveAsDefaults,
    });
    await enterWidth(user, '777');

    await saveDefaults(user);

    expect(screen.getByText(/^沒有存成預設值：寬要是 256 到/)).toBeVisible();
    expect(width()).toHaveFocus();
    expect(saveAsDefaults).not.toHaveBeenCalled();

    await enterWidth(user, '768');
    expect(screen.queryByText(/沒有存成預設值/)).toBeNull();
  });

  it.each([
    ['edits', 'saveBatch'],
    ['defaults', 'saveAsDefaults'],
  ] as const)(
    'shows why the %s were not saved, until the settings change',
    async (_, operation) => {
      const client = createFakeClient();
      const saveAsDefaults = vi.fn(client.saveAsDefaults);
      const user = renderStudio('/?batch=lake-valley', {
        ...client,
        saveAsDefaults,
        [operation]: () => Promise.reject(new Error('磁碟已滿')),
      });
      await enterWidth(user, '640');

      await saveDefaults(user);

      expect(screen.getByText('沒有存成預設值：磁碟已滿')).toBeVisible();
      expect(screen.queryByText(SAVED)).toBeNull();
      expect(saveAsDefaults).not.toHaveBeenCalled();

      await enterWidth(user, '512');
      expect(screen.queryByText(/沒有存成預設值/)).toBeNull();
    }
  );
});
