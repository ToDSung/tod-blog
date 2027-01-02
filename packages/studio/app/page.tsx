'use client';

import BatchScreen from '@/app/BatchScreen';
import BatchList from '@/components/BatchList';
import { useSelectedBatch } from '@/state/useSelectedBatch';

const BatchesPage = () => {
  const batch = useSelectedBatch();

  return (
    <div className='flex min-h-0 flex-1 gap-3 pr-5 pb-4 pl-4'>
      <BatchList selectedId={batch?.id} />
      {batch ? (
        <BatchScreen batch={batch} />
      ) : (
        <main className='flex-1 p-4 text-sm text-muted-foreground'>
          還沒有批次。按下「新批次」開始。
        </main>
      )}
    </div>
  );
};

export default BatchesPage;
