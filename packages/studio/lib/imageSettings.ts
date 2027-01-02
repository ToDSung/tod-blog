import type { BatchSettings, ImageSettings } from '@/api/types';

/** Without what belongs to the batch only, such as the prompts. */
export const imageSettingsOf = ({
  cfg,
  height,
  imagesPerPrompt,
  loraSeed,
  menuIds,
  modelSetId,
  negativePrompt,
  sampler,
  samplingSeed,
  scheduler,
  secondStage,
  steps,
  width,
}: BatchSettings | ImageSettings): ImageSettings => ({
  cfg,
  height,
  imagesPerPrompt,
  loraSeed,
  menuIds,
  modelSetId,
  negativePrompt,
  sampler,
  samplingSeed,
  scheduler,
  secondStage,
  steps,
  width,
});

const isSame = (a: unknown, b: unknown): boolean => {
  // The only lists are the ids of the menus, whose order has no meaning.
  if (Array.isArray(a) && Array.isArray(b)) {
    return new Set(a).symmetricDifference(new Set(b)).size === 0;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const other = new Map(Object.entries(b));
    const entries = Object.entries(a);
    return (
      entries.length === other.size &&
      entries.every(([key, value]) => isSame(value, other.get(key)))
    );
  }
  return a === b;
};

export const drawSame = (
  a: BatchSettings | ImageSettings,
  b: BatchSettings | ImageSettings
) => isSame(imageSettingsOf(a), imageSettingsOf(b));
