import { toast } from '@tod-workspace/ui/components/Toaster';
import { useState } from 'react';

import type { ReferenceImage } from '@/api/types';

import { useStudio } from '@/state/StudioProvider';
import { useTask } from '@/steps/settings/prompts/useTask';

const REFERENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export const reportDroppedUpload = () => {
  toast.info('參考圖還沒上傳完就離開了設定，沒有加入批次。');
};

export const useReferenceUpload = (
  onUploaded: (reference: ReferenceImage) => void
) => {
  const { client } = useStudio();
  const { cancel, error, run, running } = useTask(reportDroppedUpload);
  const [fileName, setFileName] = useState('');

  const start = (file: File) => {
    setFileName(file.name);
    void run(async () => {
      if (!REFERENCE_TYPES.includes(file.type)) {
        throw new Error('參考圖只接受 PNG、JPEG 或 WebP。');
      }
      return client.uploadReference(file);
    }, onUploaded);
  };

  return {
    error: error && `沒有上傳「${fileName}」：${error}`,
    uploadingName: running ? fileName : null,
    cancel,
    start,
  };
};

export type ReferenceUpload = ReturnType<typeof useReferenceUpload>;
