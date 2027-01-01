'use client';

import Button from '@tod-workspace/ui/components/Button';
import Field, { FieldLabel } from '@tod-workspace/ui/components/Field';
import Select, {
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@tod-workspace/ui/components/Select';
import Switch from '@tod-workspace/ui/components/Switch';
import Textarea from '@tod-workspace/ui/components/Textarea';
import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';
import FileUpload from '@tod-workspace/ui/composed/FileUpload';
import { useId, useState } from 'react';

import type { Batch, Work } from '@/api/types';

import ConfirmDialog from '@/components/ConfirmDialog';
import ImageTotal from '@/components/ImageTotal';
import NumberField from '@/components/NumberField';
import Pane from '@/components/Pane';
import SeedField from '@/components/SeedField';
import { acceptsEdits } from '@/lib/batch';
import { notifyUnfinished } from '@/lib/feedback';
import { STATUS_LABEL } from '@/lib/labels';
import { useBatchDraft } from '@/state/useBatchDraft';

const TEMPLATES = ['風景描述', '短句風格'];

const EXPANSION_EXAMPLES = [
  '初雪中的山谷與湖泊，光線是側逆光',
  '晨霧中的山谷與湖泊，光線是清晨漫射光',
  '初雪中的山谷與湖泊，光線是月光',
  '細雨中的山谷與湖泊，光線是陰天柔光',
  '初雪中的山谷與湖泊，光線是日落斜光',
];

export interface PromptsSectionProps {
  batch: Batch;
}

const PromptsSection = ({ batch }: PromptsSectionProps) => {
  const { change, editable, prompts, settings, submit } = useBatchDraft(batch);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fieldId = useId();
  const { status } = batch;
  const generates = settings.promptMode === 'generate';
  const work: Work = generates ? 'prompts' : 'images';
  const submitLabel = !generates
    ? '開始生圖'
    : status.kind === 'review'
      ? '重新產生整批'
      : '產生提示詞';

  const templateActions = (label: string) => (
    <div className='flex shrink-0 items-center gap-1'>
      <Select disabled={!editable} value='' onValueChange={notifyUnfinished}>
        <SelectTrigger
          aria-label={`${label}的範本`}
          className='min-w-28'
          size='sm'
        >
          <SelectValue placeholder='選擇範本' />
        </SelectTrigger>
        <SelectContent>
          {TEMPLATES.map(name => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        disabled={!editable}
        size='sm'
        variant='ghost'
        onClick={notifyUnfinished}
      >
        存成範本
      </Button>
    </div>
  );

  const footer = acceptsEdits(status) ? (
    <>
      <Button
        disabled={!editable}
        size='lg'
        onClick={() =>
          prompts.length > 0 ? setConfirming(true) : void submit(work)
        }
      >
        {submitLabel}
      </Button>
      {generates ? (
        <p className='text-[0.8rem] text-muted-foreground'>
          產生 {settings.promptCount} 則，確認後才開始生圖
        </p>
      ) : (
        <ImageTotal batch={{ ...batch, settings }} />
      )}
    </>
  ) : (
    <p className='text-[0.8rem] text-muted-foreground'>
      批次的狀態是「{STATUS_LABEL[status.kind]}」，設定只能查看。
    </p>
  );

  return (
    <Pane footer={footer} label='提示詞'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <h2 className='text-base font-semibold'>提示詞</h2>
        <ToggleGroup
          aria-label='提示詞模式'
          disabled={!editable}
          type='single'
          value={settings.promptMode}
          onValueChange={mode => {
            if (mode === 'generate' || mode === 'direct') {
              change({ promptMode: mode });
            }
          }}
        >
          <ToggleGroupItem value='generate'>由 Qwen4 產生</ToggleGroupItem>
          <ToggleGroupItem value='direct'>直接使用</ToggleGroupItem>
        </ToggleGroup>
      </div>

      {generates && (
        <Field>
          <div className='flex items-end justify-between gap-2'>
            <FieldLabel
              className='pb-1 text-[0.8rem]'
              htmlFor={`${fieldId}-system`}
            >
              系統提示詞
            </FieldLabel>
            {templateActions('系統提示詞')}
          </div>
          <Textarea
            className='min-h-24 leading-relaxed'
            disabled={!editable}
            id={`${fieldId}-system`}
            value={settings.systemPrompt}
            onChange={event => change({ systemPrompt: event.target.value })}
          />
        </Field>
      )}

      <Field>
        <div className='flex items-end justify-between gap-2'>
          <FieldLabel
            className='pb-1 text-[0.8rem]'
            htmlFor={`${fieldId}-user`}
          >
            使用者提示詞
          </FieldLabel>
          {templateActions('使用者提示詞')}
        </div>
        <Textarea
          className='min-h-32 leading-relaxed'
          disabled={!editable}
          id={`${fieldId}-user`}
          value={settings.userPrompt}
          onChange={event => change({ userPrompt: event.target.value })}
        />
        <Button
          className='mt-1 w-fit!'
          disabled={!editable}
          size='sm'
          variant='outline'
          onClick={notifyUnfinished}
        >
          從文字檔載入
        </Button>
      </Field>

      {generates && (
        <div className='grid grid-cols-[minmax(0,1fr)_7rem] gap-3'>
          <Field>
            <span
              className='mb-1 text-[0.8rem] leading-snug font-medium'
              id={`${fieldId}-reference`}
            >
              參考圖
            </span>
            <FileUpload
              accept='image/png,image/jpeg,image/webp'
              aria-describedby={`${fieldId}-reference`}
              disabled={!editable}
              fileName={settings.reference?.fileName}
              removeLabel='移除參考圖'
              onFileSelect={notifyUnfinished}
              onRemove={() => change({ reference: null })}
            >
              上傳 PNG、JPEG 或 WebP
            </FileUpload>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${fieldId}-count`}>則數</FieldLabel>
            <NumberField
              disabled={!editable}
              id={`${fieldId}-count`}
              min={1}
              value={settings.promptCount}
              onValueChange={promptCount => change({ promptCount })}
            />
          </Field>
        </div>
      )}

      <div className='flex flex-col gap-3'>
        <div className='flex min-h-7 items-center gap-2'>
          <Switch
            checked={settings.dynamicPrompts}
            disabled={!editable}
            id={`${fieldId}-dynamic`}
            onCheckedChange={checked => change({ dynamicPrompts: checked })}
          />
          <label
            className='text-[0.8rem] font-medium'
            htmlFor={`${fieldId}-dynamic`}
          >
            動態提示詞
          </label>
          {settings.dynamicPrompts && (
            <Button
              aria-expanded={previewing}
              className='ml-auto'
              size='sm'
              variant='outline'
              onClick={() => setPreviewing(!previewing)}
            >
              {previewing ? '收起預覽' : '預覽 5 個展開結果'}
            </Button>
          )}
        </div>
        {!settings.dynamicPrompts && (
          <p className='text-xs leading-4 text-muted-foreground'>
            關閉時，大括號與底線會原樣送出。
          </p>
        )}
        {settings.dynamicPrompts && previewing && (
          <div className='rounded-lg bg-muted/50 px-3 py-2.5 text-[0.8rem] leading-relaxed'>
            <p className='text-muted-foreground'>
              這是固定的範例，還不會展開上面的提示詞。
            </p>
            <ol className='list-decimal pl-5'>
              {EXPANSION_EXAMPLES.map(text => (
                <li key={text}>{text}</li>
              ))}
            </ol>
          </div>
        )}
        {settings.dynamicPrompts && (
          <SeedField
            disabled={!editable}
            label='動態提示詞的 seed'
            randomLabel='每次展開時隨機'
            seed={settings.dynamicSeed}
            onChange={dynamicSeed => change({ dynamicSeed })}
          />
        )}
      </div>

      <ConfirmDialog
        confirmLabel={submitLabel}
        description={`目前的 ${prompts.length} 則提示詞會被捨棄，不能復原。`}
        open={confirming}
        title='捨棄現有的提示詞？'
        onConfirm={() => void submit(work)}
        onOpenChange={setConfirming}
      />
    </Pane>
  );
};

export default PromptsSection;
