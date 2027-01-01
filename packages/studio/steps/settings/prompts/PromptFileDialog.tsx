'use client';

import Button from '@tod-workspace/ui/components/Button';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import Spinner from '@tod-workspace/ui/components/Spinner';
import { useState } from 'react';

import type { PromptFile } from '@/api/types';
import type { Task } from '@/steps/settings/prompts/useTask';

import { useStudio } from '@/state/StudioProvider';
import { useTask } from '@/steps/settings/prompts/useTask';

export interface PromptFileDialogProps {
  disabled: boolean;
  /** Belongs to the section, which blocks the submit button while it runs. */
  reading: Task;
  onLoad: (text: string) => void;
}

const PromptFileDialog = ({
  disabled,
  reading,
  onLoad,
}: PromptFileDialogProps) => {
  const { client } = useStudio();
  const listing = useTask();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<PromptFile[]>([]);
  const [pickedName, setPickedName] = useState('');

  const list = () => void listing.run(() => client.listPromptFiles(), setFiles);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    reading.cancel();
    if (next) list();
    else listing.cancel();
  };

  const pick = ({ id, name }: PromptFile) => {
    setPickedName(name);
    void reading.run(
      () => client.readPromptFile(id),
      text => {
        changeOpen(false);
        // A textarea does the same, and error positions count its characters.
        onLoad(text.replace(/\r\n?/g, '\n'));
      }
    );
  };

  const progress = listing.running
    ? '正在讀取檔案清單…'
    : reading.running
      ? `正在載入「${pickedName}」…`
      : null;
  const listed = !listing.running && listing.error === null;

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button
          className='mt-1 w-fit!'
          disabled={disabled}
          size='sm'
          variant='outline'
        >
          從文字檔載入
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>從文字檔載入</DialogTitle>
          <DialogDescription>檔案的內容會成為使用者提示詞。</DialogDescription>
        </DialogHeader>
        {listed && files.length === 0 && (
          <p>設定檔指定的資料夾裡沒有文字檔。</p>
        )}
        {listed && files.length > 0 && (
          <ul
            aria-label='文字檔'
            className='-mx-1 flex max-h-72 flex-col overflow-y-auto p-1'
          >
            {files.map(file => (
              <li key={file.id}>
                <Button
                  className='w-full justify-start'
                  disabled={reading.running}
                  variant='ghost'
                  onClick={() => pick(file)}
                >
                  <span className='truncate'>{file.name}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <p
          className={
            progress
              ? 'flex items-center gap-1.5 text-[0.8rem] text-muted-foreground'
              : 'sr-only'
          }
          role='status'
        >
          {progress && (
            <>
              <Spinner aria-hidden className='size-3.5 shrink-0' />
              {progress}
            </>
          )}
        </p>
        {listing.error && (
          <div className='flex items-center justify-between gap-2'>
            <p className='text-[0.8rem] text-destructive' role='alert'>
              沒有讀到檔案清單：{listing.error}
            </p>
            <Button size='sm' variant='outline' onClick={list}>
              再試一次
            </Button>
          </div>
        )}
        {reading.error && (
          <p className='text-[0.8rem] text-destructive' role='alert'>
            沒有載入「{pickedName}」：{reading.error}
          </p>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant='outline'>返回</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default PromptFileDialog;
