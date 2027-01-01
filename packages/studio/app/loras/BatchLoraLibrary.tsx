'use client';

import type { Batch } from '@/api/types';

import LoraLibrary from '@/app/loras/LoraLibrary';
import { useBatchDraft } from '@/state/useBatchDraft';

export interface BatchLoraLibraryProps {
  batch: Batch;
}

const BatchLoraLibrary = ({ batch }: BatchLoraLibraryProps) => {
  const { change, editable, settings } = useBatchDraft(batch);

  return (
    <LoraLibrary
      appliedIds={editable ? settings.menuIds : null}
      batch={batch}
      onAppliedChange={menuIds => change({ menuIds })}
    />
  );
};

export default BatchLoraLibrary;
