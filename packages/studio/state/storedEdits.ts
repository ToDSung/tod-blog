import type {
  BatchSettings,
  ImageSettings,
  LoraMenu,
  LoraMenuContent,
  Prompt,
  ReferenceImage,
  SecondStageSettings,
  Seed,
  StageSettings,
} from '@/api/types';
import type { BatchEdits } from '@/state/draftStore';
import type { MenuEdits } from '@/state/menuStore';

type Check<Value> = (value: unknown) => value is Value;

/** Names every field, so that a new one cannot be forgotten here. */
type Fields<Value> = { [Key in keyof Required<Value>]: Check<Value[Key]> };

const isString = (value: unknown) => typeof value === 'string';
const isNumber = (value: unknown) => typeof value === 'number';
const isBoolean = (value: unknown) => typeof value === 'boolean';

const isOneOf =
  <Value>(...options: Value[]): Check<Value> =>
  (value): value is Value =>
    options.some(option => option === value);

const isListOf =
  <Item>(isItem: Check<Item>): Check<Item[]> =>
  (value): value is Item[] =>
    Array.isArray(value) && value.every(isItem);

const fieldsOf = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const hasFields =
  <Value>(fields: Fields<Value>): Check<Value> =>
  (value): value is Value => {
    const found = fieldsOf(value);
    return (
      found !== null &&
      Object.entries<Check<unknown>>(fields).every(([key, isValid]) =>
        isValid(found[key])
      )
    );
  };

/** Every field can be missing, but none can be unknown. */
const hasSomeFields =
  <Value>(fields: Fields<Value>): Check<Partial<Value>> =>
  (value): value is Partial<Value> => {
    const found = fieldsOf(value);
    const checks = new Map(Object.entries<Check<unknown>>(fields));
    return (
      found !== null &&
      Object.entries(found).every(([key, item]) => checks.get(key)?.(item))
    );
  };

const isRandomSeed = hasFields<Extract<Seed, { mode: 'random' }>>({
  mode: isOneOf('random'),
});

const isFixedSeed = hasFields<Extract<Seed, { mode: 'fixed' }>>({
  mode: isOneOf('fixed'),
  value: isNumber,
});

const isSeed = (value: unknown): value is Seed =>
  isRandomSeed(value) || isFixedSeed(value);

const isReference = hasFields<ReferenceImage>({
  fileName: isString,
  id: isString,
});

const STAGE_FIELDS: Fields<StageSettings> = {
  cfg: isNumber,
  menuIds: isListOf(isString),
  modelSetId: isString,
  sampler: isString,
  scheduler: isString,
  steps: isNumber,
};

const IMAGE_FIELDS: Fields<ImageSettings> = {
  ...STAGE_FIELDS,
  height: isNumber,
  imagesPerPrompt: isNumber,
  loraSeed: isSeed,
  negativePrompt: isString,
  samplingSeed: isSeed,
  secondStage: hasFields<SecondStageSettings>({
    ...STAGE_FIELDS,
    denoise: isNumber,
    enabled: isBoolean,
    upscale: isOneOf(1, 1.5, 2),
  }),
  width: isNumber,
};

const SETTINGS_FIELDS: Fields<BatchSettings> = {
  ...IMAGE_FIELDS,
  drawAfterPrompts: isBoolean,
  dynamicPrompts: isBoolean,
  dynamicSeed: isSeed,
  promptCount: isNumber,
  promptMode: isOneOf('generate', 'direct'),
  reference: (value): value is ReferenceImage | null =>
    value === null || isReference(value),
  systemPrompt: isString,
  userPrompt: isString,
};

const isImageSettings = hasFields(IMAGE_FIELDS);

export const isBatchEdits: Check<BatchEdits> = hasSomeFields<BatchEdits>({
  prompts: isListOf(
    hasFields<Prompt>({
      id: isString,
      settings: (value): value is ImageSettings | null =>
        value === null || isImageSettings(value),
      text: isString,
    })
  ),
  settings: hasSomeFields(SETTINGS_FIELDS),
});

export const isMenuEdits: Check<MenuEdits> = hasSomeFields<LoraMenuContent>({
  draw: hasFields<LoraMenu['draw']>({
    count: isNumber,
    maxMultiplier: isNumber,
    minMultiplier: isNumber,
    scope: isOneOf('own', 'ownAndPrevious'),
  }),
  items: isListOf(
    hasFields<LoraMenuContent['items'][number]>({
      enabled: isBoolean,
      id: isString,
      lora: isString,
      weight: isNumber,
    })
  ),
});
