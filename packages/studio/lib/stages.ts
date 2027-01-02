import type {
  BatchStatus,
  ImageSettings,
  Stage,
  StageSettings,
} from '@/api/types';

export const UPSCALES = [1, 1.5, 2] as const;

export const stagesInUse = ({
  secondStage,
}: Pick<ImageSettings, 'secondStage'>): Stage[] =>
  secondStage.enabled ? ['first', 'second'] : ['first'];

export const stageSettings = (
  settings: ImageSettings,
  stage: Stage
): StageSettings => (stage === 'first' ? settings : settings.secondStage);

export const changeStage = (
  { secondStage }: ImageSettings,
  stage: Stage,
  changes: Partial<StageSettings>
): Partial<ImageSettings> =>
  stage === 'first' ? changes : { secondStage: { ...secondStage, ...changes } };

/** From 0 to 1, over the steps of every stage of the current image. */
export const sampledFraction = (
  status: BatchStatus,
  settings: ImageSettings
) => {
  if (status.kind !== 'generating') return 0;
  const stages = stagesInUse(settings);
  const countSteps = (counted: Stage[]) =>
    counted.reduce(
      (sum, stage) => sum + stageSettings(settings, stage).steps,
      0
    );
  const earlier = stages.slice(0, stages.indexOf(status.stage));
  return (countSteps(earlier) + status.samplingStep) / countSteps(stages);
};

export const formatSize = (
  { height, width }: Pick<ImageSettings, 'height' | 'width'>,
  upscale = 1
) => `${width * upscale} × ${height * upscale}`;

/** FR-10.2 of the Studio spec. */
const LARGEST_FINAL_SIZE = { width: 2048, height: 2560 };

/** Null when the final size is within the limit, or there is one stage. */
export const describeOversize = ({
  height,
  secondStage: { enabled, upscale },
  width,
}: Pick<ImageSettings, 'height' | 'secondStage' | 'width'>) => {
  const maxPixels = LARGEST_FINAL_SIZE.width * LARGEST_FINAL_SIZE.height;
  if (!enabled || width * upscale * (height * upscale) <= maxPixels) {
    return null;
  }
  return `最後的尺寸是 ${formatSize({ height, width }, upscale)}，超過上限（寬乘高 ${maxPixels.toLocaleString('en-US')} 像素，相當於 ${formatSize(LARGEST_FINAL_SIZE)}）。請降低放大倍率、寬或高。`;
};
