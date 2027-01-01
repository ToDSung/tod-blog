import type { Batch } from '@/api/types';

import { completedImages } from '@/lib/batch';

export const describeCancel = (batch: Batch) => {
  const completed = completedImages(batch);
  if (completed > 0) {
    return `取消後，已完成的 ${completed} 張圖片會保留，批次不能再繼續。`;
  }
  return batch.prompts.length > 0
    ? `取消後回到「待確認」，${batch.prompts.length} 則提示詞會保留。`
    : '取消後回到「編輯中」，設定會保留。';
};
