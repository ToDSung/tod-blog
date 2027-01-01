import type { LoraMenuItem } from '@/api/types';

/** One name for each item, also when a LoRA is in the menu more than once. */
export const itemLabels = (items: LoraMenuItem[]) => {
  const seen = new Map<string, number>();
  return items.map(({ lora }) => {
    const place = (seen.get(lora) ?? 0) + 1;
    seen.set(lora, place);
    return place === 1 ? lora : `${lora}（第 ${place} 個）`;
  });
};
