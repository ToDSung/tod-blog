'use client';

import Badge from '@tod-workspace/ui/components/Badge';
import Button from '@tod-workspace/ui/components/Button';
import Command, {
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@tod-workspace/ui/components/Command';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import { cn } from 'cn';
import { CheckIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';

import LoraName from '@/app/loras/LoraName';
import { useSnapshot } from '@/state/StudioProvider';

const normalize = (text: string) => text.toLowerCase().replaceAll('\\', '/');

/** Every word must occur. The default filter also accepts scattered letters. */
const matchesSearch = (lora: string, search: string) => {
  const words = normalize(search).split(/\s+/);
  return words.every(word => normalize(lora).includes(word)) ? 1 : 0;
};

export interface AddLorasDialogProps {
  /** The LoRAs that the menu already has. */
  present: string[];
  triggerId: string;
  onAdd: (loras: string[]) => void;
}

const AddLorasDialog = ({ present, triggerId, onAdd }: AddLorasDialogProps) => {
  const { loras } = useSnapshot();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) setPicked([]);
  };

  const toggle = (lora: string) =>
    setPicked(
      picked.includes(lora)
        ? picked.filter(other => other !== lora)
        : [...picked, lora]
    );

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button id={triggerId} variant='outline'>
          <PlusIcon />
          加入 LoRA
        </Button>
      </DialogTrigger>
      <DialogContent className='sm:max-w-2xl' showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>加入 LoRA</DialogTitle>
          <DialogDescription className='text-pretty'>
            可以一次選擇多個。已在選單裡的 LoRA
            也能再加入，開啟的項目會各套用一次。
          </DialogDescription>
        </DialogHeader>
        <Command
          className='h-auto bg-transparent p-0 ring-0'
          filter={matchesSearch}
          label='搜尋 LoRA'
        >
          <CommandInput placeholder='搜尋資料夾或名稱' />
          <CommandList
            aria-multiselectable
            className='mt-2 h-[min(24rem,50vh)] max-h-none'
            label='LoRA 清單'
          >
            <CommandEmpty className='text-pretty'>
              {loras.length === 0
                ? '設定檔指定的資料夾裡沒有 LoRA。'
                : '找不到符合的 LoRA。剛放進資料夾的檔案，要先按「重新掃描」才會出現。'}
            </CommandEmpty>
            {loras.map(lora => {
              const isPicked = picked.includes(lora);
              return (
                <CommandItem
                  key={lora}
                  aria-checked={isPicked}
                  className='gap-2.5 px-2 py-1.5'
                  value={lora}
                  onSelect={() => toggle(lora)}
                >
                  <span
                    className={cn(
                      'grid size-4 shrink-0 place-items-center rounded-[4px] border border-input',
                      isPicked &&
                        'border-primary bg-primary text-primary-foreground'
                    )}
                  >
                    {isPicked && (
                      <CheckIcon className='size-3.5 text-primary-foreground!' />
                    )}
                  </span>
                  <span className='min-w-0 flex-1'>
                    <LoraName lora={lora} />
                  </span>
                  {present.includes(lora) && (
                    <Badge variant='outline'>已在選單</Badge>
                  )}
                </CommandItem>
              );
            })}
          </CommandList>
        </Command>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant='outline'>返回</Button>
          </DialogClose>
          <Button
            disabled={picked.length === 0}
            onClick={() => {
              onAdd(picked);
              setOpen(false);
            }}
          >
            {picked.length === 0 ? '加入' : `加入 ${picked.length} 個`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AddLorasDialog;
