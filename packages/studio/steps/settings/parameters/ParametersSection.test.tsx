import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { StudioClient } from '@/api/client';

import { loadedSnapshot, withSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';
import { button, elapse, renderStudio } from '@/test/renderStudio';

type User = ReturnType<typeof renderStudio>;

const number = (name: string) =>
  screen.getByRole<HTMLInputElement>('spinbutton', { name });

const setNumber = async (user: User, name: string, value: string) => {
  await user.tripleClick(number(name));
  await user.keyboard(value);
};

it('starts a new batch with the defaults of Z-Image', async () => {
  const user = renderStudio();

  await user.click(button('新批次'));

  expect(
    ['寬', '高', 'steps', 'CFG'].map(name => number(name).valueAsNumber)
  ).toEqual([768, 960, 5, 1]);
  for (const [name, value] of [
    ['模型組合', 'Z-Image'],
    ['sampler', 'euler'],
    ['scheduler', 'simple'],
  ]) {
    expect(screen.getByRole('combobox', { name }).textContent).toBe(value);
  }
});

it('says which values a model set changed, and leaves out the others', async () => {
  const user = renderStudio('/?batch=lake-valley');
  await setNumber(user, '高', '768');

  await user.click(screen.getByRole('combobox', { name: '模型組合' }));
  await user.click(screen.getByRole('option', { name: 'Z-Image（柔和）' }));

  expect(
    screen.getByText(
      '已套用「Z-Image（柔和）」的預設值：寬 768 改為 1024、steps 5 改為 8、CFG 1 改為 1.5、sampler euler 改為 dpmpp_2m、scheduler simple 改為 normal。'
    )
  ).toBeVisible();
});

it('says that the negative prompt has no effect at CFG 1, and keeps its text', async () => {
  const user = renderStudio('/?batch=lake-valley');
  const negative = () => screen.getByRole('textbox', { name: '負面提示詞' });
  const note = 'CFG 為 1 時，負面提示詞沒有作用。';
  await user.click(screen.getByRole('switch', { name: '雙採樣' }));
  expect(negative()).toHaveAccessibleDescription(note);

  await user.type(negative(), '過度曝光的天空');
  await setNumber(user, 'CFG', '2');
  expect(screen.queryByText(note)).toBeNull();

  await setNumber(user, 'CFG', '1');
  expect(screen.getByText(note)).toBeVisible();
  expect(negative()).toHaveValue('過度曝光的天空');
});

it.each([
  ['取樣的 seed', 'samplingSeed', 'loraSeed'],
  ['LoRA 抽選的 seed', 'loraSeed', 'samplingSeed'],
] as const)('fixes only the %s', async (label, changed, other) => {
  const client = createFakeClient();
  const user = renderStudio('/?batch=lake-valley', client);

  await user.click(
    within(screen.getByRole('radiogroup', { name: label })).getByRole('radio', {
      name: '固定',
    })
  );
  await setNumber(user, `${label} 的值`, '42');
  await elapse(1000);

  const { settings } = loadedSnapshot(client).batches[0];
  expect(settings[changed]).toEqual({ mode: 'fixed', value: 42 });
  expect(settings[other]).toEqual({ mode: 'random' });
});

describe('an invalid number', () => {
  const REASON = '寬要是 256 到 2048 之間，而且是 16 的倍數。';
  const statusOf = (client: StudioClient, batchId: string) =>
    loadedSnapshot(client).batches.find(({ id }) => id === batchId)!.status
      .kind;

  it.each(['300', '240', '2064', '{Backspace}'])(
    'stops the submit, says which field, and focuses it: %s',
    async text => {
      const client = createFakeClient();
      const user = renderStudio('/?batch=lake-valley', client);

      await setNumber(user, '寬', text);
      await user.click(button('產生提示詞'));
      await elapse(1000);

      expect(statusOf(client, 'lake-valley')).toBe('draft');
      expect(screen.getByText(`沒有送出：${REASON}`)).toBeVisible();
      expect(screen.getByText(REASON)).toBeVisible();
      expect(number('寬')).toHaveFocus();

      await setNumber(user, '寬', '512');
      expect(screen.queryByText(/沒有送出/)).toBeNull();
      await user.click(button('產生提示詞'));
      await elapse(0);
      expect(statusOf(client, 'lake-valley')).not.toBe('draft');
      expect(loadedSnapshot(client).batches[0].settings.width).toBe(512);
    }
  );

  it('is refused before the question whether to drop the prompts', async () => {
    const user = renderStudio('/?batch=coast-dawn&step=settings');

    await setNumber(user, '寬', '300');
    await user.click(button('重新產生整批'));

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(number('寬')).toHaveFocus();
  });

  it('is dropped with its refusal when the user leaves the step', async () => {
    const client = createFakeClient();
    const user = renderStudio('/?batch=coast-dawn&step=settings', client);
    await setNumber(user, '寬', '300');
    await user.click(button('重新產生整批'));

    await user.click(button('提示詞與設定'));
    expect(screen.queryByText(/沒有送出/)).toBeNull();
    await user.click(button('基座'));
    expect(number('寬')).toHaveValue(768);
    await user.click(button('提示詞與設定'));
    await user.click(button('確認並開始生圖'));
    await elapse(0);

    expect(statusOf(client, 'coast-dawn')).not.toBe('review');
  });

  it.each([
    ['steps', '150', 5],
    ['每則張數', '1000', 3],
    ['寬', '10240', 768],
  ])(
    'leaves no part of itself behind as the value: %s %s',
    async (name, text, before) => {
      const client = createFakeClient();
      const user = renderStudio('/?batch=coast-dawn&step=settings', client);
      await setNumber(user, name, text);
      expect(number(name)).toHaveValue(Number(text));

      await user.click(button('提示詞與設定'));
      await user.click(button('基座'));
      expect(number(name)).toHaveValue(before);
      await user.click(button('提示詞與設定'));
      await user.click(button('確認並開始生圖'));
      await elapse(0);

      const { settings } = loadedSnapshot(client).batches.find(
        ({ id }) => id === 'coast-dawn'
      )!;
      expect([
        settings.steps,
        settings.imagesPerPrompt,
        settings.width,
      ]).toEqual([5, 3, 768]);
    }
  );

  it('does not stop another batch', async () => {
    const client = createFakeClient();
    const user = renderStudio('/?batch=lake-valley', client);
    await setNumber(user, '寬', '300');

    await user.click(screen.getByRole('button', { name: /^海岸晨光/ }));
    await user.click(button('確認並開始生圖'));
    await elapse(0);

    expect(statusOf(client, 'coast-dawn')).not.toBe('review');
  });

  it('gives way to the defaults of a model set, also when the value is the same', async () => {
    const user = renderStudio('/?batch=lake-valley');
    await setNumber(user, '高', '768');
    await user.tab();
    await setNumber(user, '高', '5');
    await setNumber(user, 'steps', '0');
    await setNumber(user, '每則張數', '0');

    await user.click(screen.getByRole('combobox', { name: '模型組合' }));
    await user.click(screen.getByRole('option', { name: 'Z-Image（柔和）' }));

    expect(number('高')).toHaveValue(768);
    expect(number('steps')).toHaveValue(8);
    expect(number('每則張數')).toHaveValue(0);
    expect(number('每則張數')).toHaveAttribute('aria-invalid', 'true');
  });

  it('can also be a seed or the number of prompts', async () => {
    const user = renderStudio('/?batch=lake-valley');
    await user.click(screen.getAllByRole('radio', { name: '固定' })[0]);

    await setNumber(user, '取樣的 seed 的值', '-1');
    await user.click(button('產生提示詞'));
    expect(
      screen.getByText(
        '沒有送出：取樣的 seed 要是 0 到 9007199254740892 之間的整數。'
      )
    ).toBeVisible();

    await user.click(screen.getAllByRole('radio', { name: '每張圖隨機' })[0]);
    await setNumber(user, '則數', '0');
    await user.click(button('產生提示詞'));
    expect(screen.getByText('沒有送出：則數要是 1 以上的整數。')).toBeVisible();
  });
});

it('offers the samplers of the server, and keeps one that is not listed any more', async () => {
  const client = createFakeClient();
  const [batch] = loadedSnapshot(client).batches;
  const user = renderStudio(
    '/?batch=lake-valley',
    withSnapshot(client, {
      batches: [
        {
          ...batch,
          settings: {
            ...batch.settings,
            sampler: 'old-sampler',
            scheduler: 'old-scheduler',
          },
        },
      ],
      samplers: ['first', 'second'],
      schedulers: ['third'],
    })
  );
  const options = () =>
    screen.getAllByRole('option').map(({ textContent }) => textContent);

  const sampler = screen.getByRole('combobox', { name: 'sampler' });
  expect(sampler).toHaveTextContent('old-sampler');
  await user.click(sampler);
  expect(options()).toEqual(['first', 'second', 'old-sampler']);
  await user.keyboard('{Escape}');

  const scheduler = screen.getByRole('combobox', { name: 'scheduler' });
  expect(scheduler).toHaveTextContent('old-scheduler');
  await user.click(scheduler);
  expect(options()).toEqual(['third', 'old-scheduler']);
});
