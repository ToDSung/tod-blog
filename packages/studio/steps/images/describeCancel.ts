import type { Batch } from '@/api/types';

import { completedImages, completedInRound, statusWork } from '@/lib/batch';

export const describeCancel = (batch: Batch) => {
  const { prompts, round, status } = batch;
  if (statusWork(status) === 'images' && completedImages(batch) > 0) {
    const completed = completedInRound(batch);
    const now = completed > 0 ? `已完成的 ${completed} 張圖片` : '';
    const before = round && round.number > 1 ? '先前的圖片' : '';
    const kept = now && before ? `${now}與${before}都` : now || before;
    return `取消後，${kept}會保留，這一輪不能再繼續。`;
  }
  return prompts.length > 0
    ? `取消後回到「待確認」，${prompts.length} 則提示詞會保留。`
    : '取消後回到「編輯中」，設定會保留。';
};
