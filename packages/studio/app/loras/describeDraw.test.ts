import { describe, expect, it } from 'vitest';

import type { LoraMenu } from '@/api/types';

import { describeDraw } from '@/app/loras/describeDraw';
import { drawLoras } from '@/test/fake/drawLoras';
import { seededRandom } from '@/test/fake/random';

const menuWith = (
  id: string,
  draw: Partial<LoraMenu['draw']>,
  items: [lora: string, enabled: boolean, weight?: number, missing?: boolean][]
): LoraMenu => ({
  id,
  name: id,
  draw: {
    count: 1,
    minMultiplier: 1,
    maxMultiplier: 1,
    scope: 'own',
    ...draw,
  },
  items: items.map(([lora, enabled, weight = 0.5, fileMissing = false]) => ({
    id: lora,
    enabled,
    fileMissing,
    lora,
    weight,
  })),
});

const first = menuWith('first', {}, [
  ['ink', false],
  ['fog', false],
]);
const second = menuWith('second', { scope: 'ownAndPrevious' }, [
  ['fog', false],
  ['dusk', false],
  ['zero', false, 0],
  ['lost', false, 0.5, true],
]);
const ownOnly = { ...second, draw: first.draw };
const last = menuWith('last', {}, [['dusk', true]]);
const menus = [first, second, last];

describe('describeDraw', () => {
  it.each([
    ['only its own items', ownOnly, null, '從 2 個候選'],
    // ink, fog and dusk: fog counts once.
    ['the items of every menu before it', second, null, '從 3 個候選'],
    ['only the menus that the batch applies', second, ['second'], '從 2 個'],
    [
      'no LoRA that the batch already turns on',
      second,
      ['first', 'second', 'last'],
      '從 2 個候選',
    ],
  ])('counts %s', (_, menu, appliedIds, expected) => {
    const { text } = describeDraw({
      appliedIds,
      batchName: '湖泊',
      menuId: menu.id,
      menus: menus.map(other => (other.id === menu.id ? menu : other)),
    });

    expect(text).toContain(expected);
  });

  it('leaves the earlier menus out of the scope 這份選單', () => {
    const before = menuWith('before', { count: 2 }, [
      ['fog', true],
      ['dusk', false],
    ]);
    const { text } = describeDraw({
      appliedIds: [before.id],
      batchName: '湖泊',
      menuId: ownOnly.id,
      menus: [before, ownOnly],
    });

    expect(text).toContain('從 2 個候選抽 1 個');
    expect(text).not.toContain('前面的選單');
  });

  it('shows swapped multipliers in the order in which they are used', () => {
    const menu = menuWith('only', { minMultiplier: 2, maxMultiplier: -2 }, [
      ['ink', false],
    ]);

    expect(
      describeDraw({ appliedIds: null, menuId: menu.id, menus: [menu] }).text
    ).toContain('權重乘以 -2 到 2 之間');
  });
});

/** The fewest and the most that the last menu really draws, over many seeds. */
const observe = (menus: LoraMenu[]) => {
  const withoutLast = menus.map((menu, index) =>
    index === menus.length - 1
      ? { ...menu, draw: { ...menu.draw, count: 0 } }
      : menu
  );
  const counts = Array.from({ length: 300 }, (_, seed) => {
    const drawn = (list: LoraMenu[]) =>
      drawLoras(list, seed).filter(lora => lora.drawn).length;
    return drawn(menus) - drawn(withoutLast);
  });
  return { fewest: Math.min(...counts), most: Math.max(...counts) };
};

const describeLast = (menus: LoraMenu[]) => {
  const { text, warning } = describeDraw({
    appliedIds: menus.map(({ id }) => id),
    batchName: '湖泊',
    menuId: menus[menus.length - 1].id,
    menus,
  });
  const amount = /個候選(最多)?抽 (\d+) 個/.exec(text);
  return {
    isLimit: amount?.[1] !== undefined,
    most: Number(amount?.[2] ?? 0),
    warning,
  };
};

const off = (...loras: string[]) =>
  loras.map((lora): [string, boolean] => [lora, false]);

const previous = (count: number) => ({
  count,
  scope: 'ownAndPrevious' as const,
});

describe('the number in the text', () => {
  it.each<[string, LoraMenu[], number, boolean, boolean]>([
    [
      'an earlier menu that shares no candidate',
      [
        menuWith('a', { count: 2 }, off('ink', 'fog')),
        menuWith('b', { count: 1 }, off('dusk', 'moss')),
      ],
      1,
      false,
      false,
    ],
    [
      'an earlier menu that takes a shared candidate',
      [
        menuWith('a', { count: 1 }, off('ink', 'fog')),
        menuWith('b', previous(2), off('dusk')),
      ],
      2,
      true,
      false,
    ],
    [
      'an earlier menu that leaves too few',
      [
        menuWith('a', { count: 2 }, off('ink', 'fog')),
        menuWith('b', { count: 3 }, off('ink', 'fog', 'dusk')),
      ],
      1,
      true,
      true,
    ],
    [
      'an earlier menu that can leave the shared candidate',
      [
        menuWith('a', { count: 1 }, off('ink', 'fog')),
        menuWith('b', { count: 2 }, off('ink', 'dusk')),
      ],
      2,
      true,
      false,
    ],
    [
      'a menu that runs out because an earlier one took its only LoRA',
      [
        menuWith('a', { count: 1 }, off('ink', 'fog')),
        menuWith('b', { count: 1 }, off('ink')),
        menuWith('c', previous(5), off('dusk')),
      ],
      2,
      true,
      true,
    ],
  ])('fits %s', (_, list, most, isLimit, warns) => {
    const described = describeLast(list);

    expect(described).toMatchObject({ isLimit, most });
    expect(described.warning !== null).toBe(warns);
    expect(observe(list).most).toBe(most);
  });

  it.each([
    ['is reached with one earlier menu', 2],
    ['is never exceeded with several earlier menus', 4],
  ])('%s', (_, size) => {
    const random = seededRandom(7);
    const upTo = (max: number) => Math.floor(random() * (max + 1));
    const pool = ['ink', 'fog', 'dusk', 'moss', 'rain', 'snow'];

    for (let round = 0; round < 80; round++) {
      const list = Array.from({ length: size }, (__, index) =>
        menuWith(
          `menu-${index}`,
          {
            count: 1 + upTo(2),
            scope: random() < 0.5 ? 'own' : 'ownAndPrevious',
          },
          pool
            .filter(() => random() < 0.5)
            .map(lora => [lora, random() < 0.1, random() < 0.1 ? 0 : 0.5])
        )
      );
      const { isLimit, most, warning } = describeLast(list);
      const observed = observe(list);
      const label = JSON.stringify(list);

      expect(observed.most, label).toBeLessThanOrEqual(most);
      if (size === 2) expect(observed.most, label).toBe(most);
      if (!isLimit) expect(observed.fewest, label).toBe(most);
      expect(warning !== null, label).toBe(most < list[size - 1].draw.count);
    }
  });
});
