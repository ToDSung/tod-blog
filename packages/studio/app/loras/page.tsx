'use client';

import BatchLoraLibrary from '@/app/loras/BatchLoraLibrary';
import LoraLibrary from '@/app/loras/LoraLibrary';
import { useSelectedBatch } from '@/state/useSelectedBatch';

const LorasPage = () => {
  const batch = useSelectedBatch();

  return batch ? <BatchLoraLibrary batch={batch} /> : <LoraLibrary />;
};

export default LorasPage;
