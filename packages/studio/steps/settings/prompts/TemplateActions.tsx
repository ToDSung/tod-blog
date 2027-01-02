'use client';

import Button from '@tod-workspace/ui/components/Button';
import Dialog, {
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@tod-workspace/ui/components/Dialog';
import { FieldError } from '@tod-workspace/ui/components/Field';
import Input from '@tod-workspace/ui/components/Input';
import Select, {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@tod-workspace/ui/components/Select';
import { useId, useState } from 'react';

import type { PromptTemplate } from '@/api/types';
import type { FormEvent } from 'react';

import ConfirmDialog from '@/components/ConfirmDialog';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { usePendingOperation } from '@/state/usePendingOperation';

export interface TemplateActionsProps {
  disabled: boolean;
  kind: PromptTemplate['kind'];
  label: string;
  text: string;
  onChoose: (text: string) => void;
}

const TemplateActions = ({
  disabled,
  kind,
  label,
  text,
  onChoose,
}: TemplateActionsProps) => {
  const { client } = useStudio();
  const { pending, run } = usePendingOperation();
  const templates = useSnapshot().templates.filter(
    template => template.kind === kind
  );
  const errorId = useId();
  const [naming, setNaming] = useState(false);
  const [nameMissing, setNameMissing] = useState(false);
  const [replacedName, setReplacedName] = useState('');
  const [confirming, setConfirming] = useState(false);

  const choose = (templateId: string) => {
    const template = templates.find(({ id }) => id === templateId);
    if (template) onChoose(template.text);
  };

  const save = (name: string) =>
    run(async () => {
      await client.saveTemplate({ kind, name, text });
      setNaming(false);
    });

  const changeNaming = (open: boolean) => {
    setNaming(open);
    setNameMissing(false);
  };

  const submitName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get('name')).trim();
    if (!name) {
      setNameMissing(true);
    } else if (templates.some(template => template.name === name)) {
      setReplacedName(name);
      setConfirming(true);
    } else {
      save(name);
    }
  };

  return (
    <div className='flex shrink-0 items-center gap-1'>
      <Select
        disabled={disabled || templates.length === 0}
        value=''
        onValueChange={choose}
      >
        <SelectTrigger
          aria-label={`${label}的範本`}
          className='min-w-28'
          size='sm'
        >
          <SelectValue
            placeholder={templates.length > 0 ? '選擇範本' : '還沒有範本'}
          />
        </SelectTrigger>
        <SelectContent
          onKeyDown={event => {
            // The rest of the key press would click 「返回」 in the warning that just opened.
            if (event.key === 'Enter') event.preventDefault();
          }}
        >
          {templates.map(({ id, name }) => (
            <SelectItem key={id} value={id}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Dialog open={naming} onOpenChange={changeNaming}>
        <DialogTrigger asChild>
          <Button
            aria-label={`把${label}存成範本`}
            disabled={disabled || pending || !text.trim()}
            size='sm'
            variant='ghost'
          >
            存成範本
          </Button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined} showCloseButton={false}>
          <form className='grid gap-4' onSubmit={submitName}>
            <DialogHeader>
              <DialogTitle>把{label}存成範本</DialogTitle>
            </DialogHeader>
            <div className='grid gap-1'>
              <Input
                aria-describedby={nameMissing ? errorId : undefined}
                aria-invalid={nameMissing}
                aria-label='範本名稱'
                name='name'
                required
                onChange={() => setNameMissing(false)}
              />
              <FieldError id={errorId}>
                {nameMissing && '名稱不能只有空白。'}
              </FieldError>
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button type='button' variant='outline'>
                  返回
                </Button>
              </DialogClose>
              <Button disabled={pending} type='submit'>
                儲存
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        confirmLabel='取代'
        description='範本原本的內容會被覆蓋，不能復原。'
        open={confirming}
        title={`取代範本「${replacedName}」？`}
        onConfirm={() => save(replacedName)}
        onOpenChange={setConfirming}
      />
    </div>
  );
};

export default TemplateActions;
