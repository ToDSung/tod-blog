import { useState } from 'react';

import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { useTask } from '@/state/useTask';

const describeScan = (before: string[], after: string[]) => {
  const added = after.filter(lora => !before.includes(lora)).length;
  const removed = before.filter(lora => !after.includes(lora)).length;
  const changes = [
    added > 0 && `新增 ${added} 個`,
    removed > 0 && `減少 ${removed} 個`,
  ].filter(Boolean);
  return `掃描完成，${changes.join('、') || '檔案沒有變動'}，共 ${after.length} 個 LoRA。`;
};

export const useRescan = () => {
  const { client } = useStudio();
  const { loras } = useSnapshot();
  const { error, run, running } = useTask();
  const [result, setResult] = useState<string | null>(null);

  const scan = async () => {
    await client.rescanLoras();
    const snapshot = client.getSnapshot();
    return snapshot.connection === 'connecting' ? loras : snapshot.loras;
  };

  return {
    error,
    result,
    running,
    start: () => {
      if (running) return;
      setResult(null);
      void run(scan, after => setResult(describeScan(loras, after)));
    },
  };
};

export type Rescan = ReturnType<typeof useRescan>;
