'use client';

import Button from '@tod-workspace/ui/components/Button';

import type { Batch } from '@/api/types';

import { useBatchDraft } from '@/state/useBatchDraft';
import { useMenus } from '@/state/useMenus';

interface SaveLineProps {
  canEdit: boolean;
  error: string | null;
  hasUnsavedEdits: boolean;
  onRetry: () => void;
}

const SaveLine = ({
  canEdit,
  error,
  hasUnsavedEdits,
  onRetry,
}: SaveLineProps) => {
  if (error) {
    return (
      <div className='flex min-w-0 items-center gap-2'>
        <p className='text-[0.8rem] text-destructive' role='alert'>
          {error}
        </p>
        {hasUnsavedEdits && (
          <Button size='sm' variant='outline' onClick={onRetry}>
            再試一次
          </Button>
        )}
      </div>
    );
  }
  if (!canEdit && !hasUnsavedEdits) return null;
  return (
    <p className='text-[0.8rem] text-muted-foreground'>
      {hasUnsavedEdits ? '儲存中' : '已儲存'}
    </p>
  );
};

const BatchSaveStatus = ({ batch }: { batch: Batch }) => {
  const draft = useBatchDraft(batch);
  const menus = useMenus();
  const { promptsEditable, saveError, submitError } = draft;

  const error = () => {
    if (promptsEditable && submitError) return `沒有送出：${submitError}`;
    if (saveError) return `沒有儲存：${saveError}`;
    return menus.saveError;
  };

  return (
    <SaveLine
      canEdit={promptsEditable}
      error={error()}
      hasUnsavedEdits={draft.hasUnsavedEdits || menus.hasUnsavedEdits}
      onRetry={draft.retrySave}
    />
  );
};

const MenuSaveStatus = () => {
  const { hasUnsavedEdits, retrySave, saveError } = useMenus();

  return (
    <SaveLine
      canEdit
      error={saveError}
      hasUnsavedEdits={hasUnsavedEdits}
      onRetry={retrySave}
    />
  );
};

export interface SaveStatusProps {
  /** Without a batch, only the menus have a status. */
  batch?: Batch;
}

const SaveStatus = ({ batch }: SaveStatusProps) =>
  batch ? <BatchSaveStatus batch={batch} /> : <MenuSaveStatus />;

export default SaveStatus;
