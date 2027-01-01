import type { ImageRecord, LoraMenu } from '@/api/types';

import { seededRandom } from '@/test/fake/random';

export const drawLoras = (
  menus: LoraMenu[],
  seed: number
): ImageRecord['loras'] => {
  const random = seededRandom(seed);
  const used = new Set(
    menus.flatMap(({ items }) =>
      items.filter(({ enabled }) => enabled).map(({ lora }) => lora)
    )
  );

  return menus.flatMap(({ draw, items }, index) => {
    const applied = items
      .filter(({ enabled }) => enabled)
      .map(({ lora, weight }) => ({ lora, weight, drawn: false }));
    const sources =
      draw.scope === 'own'
        ? items
        : menus.slice(0, index + 1).flatMap(menu => menu.items);
    let candidates = sources.filter(
      ({ enabled, fileMissing, weight }) =>
        !enabled && !fileMissing && weight !== 0
    );
    const drawn: ImageRecord['loras'] = [];
    while (drawn.length < draw.count) {
      candidates = candidates.filter(({ lora }) => !used.has(lora));
      if (candidates.length === 0) break;
      const { lora, weight } =
        candidates[Math.floor(random() * candidates.length)];
      const { maxMultiplier, minMultiplier } = draw;
      const multiplier =
        minMultiplier + (maxMultiplier - minMultiplier) * random();
      used.add(lora);
      drawn.push({
        lora,
        weight: Number((weight * multiplier).toFixed(4)),
        drawn: true,
      });
    }
    return [...applied, ...drawn];
  });
};
