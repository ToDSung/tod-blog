import type { Batch, LoadedSnapshot } from '@/api/types';

import { batchAhead, roundImages } from '@/lib/batch';
import { isLow } from '@/lib/resources';

const describeShortage = ({ commit, ram }: LoadedSnapshot['resources']) => {
  const low = [
    { label: '可用 RAM', ...ram },
    { label: '可用 commit', ...commit },
  ].filter(isLow);
  return low.map(({ label }) => `${label} `).join('與') || '資源';
};

/** What image generation is doing, or why it does not go on. Empty once it ended. */
export const describeRun = (batch: Batch, snapshot: LoadedSnapshot) => {
  const { id, status } = batch;
  const next = `第 ${roundImages(batch).length + 1} 張`;
  switch (status.kind) {
    case 'queued': {
      const ahead = batchAhead(snapshot, id);
      return ahead ? `排在「${ahead.name}」後面。` : '等待 ComfyUI 就緒。';
    }
    case 'generating':
      return `正在畫${next}。`;
    case 'paused':
      return `${describeShortage(snapshot.resources)}不足，${next}還沒有送出。`;
    case 'interrupted':
      return `${status.reason}。`;
    default:
      return '';
  }
};
