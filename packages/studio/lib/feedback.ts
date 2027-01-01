import { toast } from '@tod-workspace/ui/components/Toaster';

export const reportDroppedEdits = (batchName: string) => {
  toast.warning(`「${batchName}」已經在別處送出，還沒儲存的修改已捨棄。`);
};

/** The subject names what lacks the menus, such as 「海岸」的複本. */
export const reportDeletedMenus = (subject: string, menuNames: string[]) => {
  if (menuNames.length === 0) return;
  const names = menuNames.map(name => `「${name}」`).join('');
  toast.warning(`${subject}少了已刪除的選單：${names}`, {
    action: { label: '知道了', onClick: () => {} },
    description: '生圖時不會套用這些選單的 LoRA。',
    duration: Infinity,
  });
};

export const reportFailure = (operation: Promise<unknown>) => {
  operation.catch((error: Error) => toast.error(error.message));
};
