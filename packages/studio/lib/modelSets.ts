import type {
  ImageSettings,
  ModelSet,
  SecondStageSettings,
  Stage,
} from '@/api/types';

import { NUMBER_SETTINGS } from '@/lib/numbers';

type Defaults = ModelSet['defaults'];

type StageSets = Pick<ImageSettings, 'modelSetId' | 'secondStage'>;

/** The last change of a set or of the switch, shown where the user made it. */
export interface SetsNote {
  place: Stage | 'switch';
  text: string;
}

interface SecondStageChange {
  /** Tells the user what changed. Empty when only the switch did. */
  note: string;
  secondStage: SecondStageSettings;
}

const DEFAULT_LABELS = {
  width: NUMBER_SETTINGS.width.label,
  height: NUMBER_SETTINGS.height.label,
  steps: NUMBER_SETTINGS.steps.label,
  cfg: NUMBER_SETTINGS.cfg.label,
  sampler: 'sampler',
  scheduler: 'scheduler',
} satisfies Record<keyof Defaults, string>;

/** The sets that the second stage can use, as FR-10.3 of the Studio spec says. */
export const fittingSets = (modelSets: ModelSet[], firstId: string) => {
  const first = modelSets.find(({ id }) => id === firstId);
  return modelSets.filter(
    ({ textEncoder, vae }) =>
      textEncoder === first?.textEncoder && vae === first.vae
  );
};

export const otherFittingSet = (modelSets: ModelSet[], firstId: string) =>
  fittingSets(modelSets, firstId).find(({ id }) => id !== firstId);

const secondStageFits = (
  { modelSetId, secondStage }: StageSets,
  modelSets: ModelSet[]
) =>
  fittingSets(modelSets, modelSetId).some(
    ({ id }) => id === secondStage.modelSetId
  );

/** What a set fills in for one stage. The size belongs to both stages. */
export const stageDefaults = ({ defaults, id }: ModelSet) => ({
  modelSetId: id,
  steps: defaults.steps,
  cfg: defaults.cfg,
  sampler: defaults.sampler,
  scheduler: defaults.scheduler,
});

/** Lists only the values that the settings have, so no size for the second stage. */
export const describeSwitch = (
  { defaults, name }: ModelSet,
  settings: Partial<Defaults>
) => {
  const keys = Object.keys(DEFAULT_LABELS) as (keyof Defaults)[];
  const changes = keys
    .filter(key => key in settings && settings[key] !== defaults[key])
    .map(
      key => `${DEFAULT_LABELS[key]} ${settings[key]} 改為 ${defaults[key]}`
    );
  return changes.length > 0
    ? `已套用「${name}」的預設值：${changes.join('、')}。`
    : `「${name}」的預設值和原本的參數相同，沒有改變。`;
};

const describeMisfit = (
  { modelSetId, secondStage }: StageSets,
  modelSets: ModelSet[]
) => {
  const nameOf = (setId: string) =>
    modelSets.find(({ id }) => id === setId)?.name ?? setId;
  return `第二段的「${nameOf(secondStage.modelSetId)}」不能和第一段的「${nameOf(modelSetId)}」搭配`;
};

const moveSecondStage = (
  settings: StageSets,
  modelSets: ModelSet[],
  target: ModelSet
): SecondStageChange => ({
  note: `${describeMisfit(settings, modelSets)}，所以改用「${target.name}」。${describeSwitch(target, settings.secondStage)}`,
  secondStage: {
    ...settings.secondStage,
    ...stageDefaults(target),
    enabled: true,
  },
});

/** Null when the second stage is off or already fits the first one. */
export const followFirstStage = (
  settings: StageSets,
  modelSets: ModelSet[]
): SecondStageChange | null => {
  const { modelSetId, secondStage } = settings;
  if (!secondStage.enabled || secondStageFits(settings, modelSets)) return null;
  const target = otherFittingSet(modelSets, modelSetId);
  return target
    ? moveSecondStage(settings, modelSets, target)
    : {
        note: `${describeMisfit(settings, modelSets)}，也沒有其他可以搭配的組合，所以已關閉雙採樣。`,
        secondStage: { ...secondStage, enabled: false },
      };
};

/** Null when not even the set of the first stage is left to use. */
export const turnOnSecondStage = (
  settings: StageSets,
  modelSets: ModelSet[]
): SecondStageChange | null => {
  const { modelSetId, secondStage } = settings;
  if (secondStageFits(settings, modelSets)) {
    return { note: '', secondStage: { ...secondStage, enabled: true } };
  }
  const target =
    otherFittingSet(modelSets, modelSetId) ??
    fittingSets(modelSets, modelSetId).at(0);
  return target ? moveSecondStage(settings, modelSets, target) : null;
};
