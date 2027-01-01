import { toast } from '@tod-workspace/ui/components/Toaster';

export const notifyUnfinished = () => {
  toast.info('這個功能還沒完成。', { id: 'unfinished' });
};

export const reportDroppedEdits = (batchName: string) => {
  toast.warning(`「${batchName}」已經在別處送出，還沒儲存的修改已捨棄。`);
};

export const reportFailure = (operation: Promise<unknown>) => {
  operation.catch((error: Error) => toast.error(error.message));
};
