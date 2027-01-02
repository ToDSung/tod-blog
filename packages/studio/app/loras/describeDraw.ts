import type { LoraMenu, Stage } from '@/api/types';

import { STAGE_LABEL } from '@/lib/labels';

export interface DrawContext {
  /** Null when no batch decides which menus apply together. */
  appliedIds: string[] | null;
  batchName?: string;
  /** The place of the prompt that applies `appliedIds`, counted from 1. */
  group?: number;
  /** One of `menus`. */
  menuId: string;
  /** In the order in which they apply. */
  menus: LoraMenu[];
  /** When the batch has two, the one that applies `appliedIds`. */
  stage?: Stage;
}

/** Follows the drawing rules of FR-5.7 in specs/studio/spec.md. */
export const describeDraw = ({
  appliedIds,
  batchName,
  group,
  menuId,
  menus,
  stage,
}: DrawContext): { text: string; warning: string | null } => {
  const index = menus.findIndex(({ id }) => id === menuId);
  const menu = menus[index];
  const { count, maxMultiplier, minMultiplier, scope } = menu.draw;
  const usesPrevious = scope === 'ownAndPrevious';
  const isApplied = appliedIds?.includes(menuId) ?? false;
  const upToHere = menus.slice(0, index + 1);
  const alone = usesPrevious ? upToHere : [menu];
  const together = isApplied
    ? menus.filter(({ id }) => appliedIds?.includes(id))
    : alone;

  const enabled = new Set(
    together.flatMap(({ items }) =>
      items.filter(item => item.enabled).map(({ lora }) => lora)
    )
  );
  const sourcesOf = (other: LoraMenu) => {
    const from =
      other.draw.scope === 'own'
        ? [other]
        : together.slice(0, together.indexOf(other) + 1);
    return new Set(
      from
        .flatMap(({ items }) => items)
        .filter(
          ({ enabled: isOn, fileMissing, lora, weight }) =>
            !isOn && !fileMissing && weight !== 0 && !enabled.has(lora)
        )
        .map(({ lora }) => lora)
    );
  };
  const sources = sourcesOf(menu);
  const candidates = sources.size;
  const earlier = together
    .slice(0, together.indexOf(menu))
    .filter(({ draw }) => draw.count > 0)
    .map(other => ({ count: other.draw.count, loras: sourcesOf(other) }));
  const shares = earlier.some(({ loras }) => !loras.isDisjointFrom(sources));
  // Each earlier menu takes at least what it cannot draw elsewhere. Together
  // they can take more, so the result is a limit and not always reached.
  const taken = earlier.map(
    ({ count: wanted, loras }) =>
      Math.min(wanted, loras.size) - loras.difference(sources).size
  );
  const most = Math.min(count, candidates - Math.max(0, ...taken));

  if (count === 0) {
    return {
      text: `抽選數量是 0，只套用開啟的項目。關閉的項目是候選，目前有 ${candidates} 個。`,
      warning: null,
    };
  }

  const [low, high] = [minMultiplier, maxMultiplier].toSorted((a, b) => a - b);
  const multiplier =
    low === high
      ? `權重乘以 ${low}`
      : `權重乘以 ${low} 到 ${high} 之間的隨機值`;
  const scopeNote = () => {
    if (!usesPrevious) return '';
    return isApplied
      ? `前面的選單只計算「${batchName}」${group ? `第 ${group} 組` : ''}${stage ? STAGE_LABEL[stage] : ''}套用的。`
      : '這裡計算前面的全部選單，生圖時只計算批次套用的。';
  };
  if (candidates === 0) {
    return { text: '', warning: '沒有候選，所以不會抽中任何項目。' };
  }

  const amount = shares
    ? `最多抽 ${most} 個，不含前面的選單已經抽中的`
    : `抽 ${most} 個`;
  const warning = () => {
    if (count <= most) return null;
    return shares
      ? `抽選數量比能抽的候選多，每張圖最多抽 ${most} 個。`
      : `抽選數量比候選多，每張圖會套用全部 ${candidates} 個候選。`;
  };

  return {
    text: `每張圖從 ${candidates} 個候選${amount}，${multiplier}。候選是關閉的項目，不含權重為 0、缺少檔案或已經開啟的 LoRA。${scopeNote()}`,
    warning: warning(),
  };
};
