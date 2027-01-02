'use client';

import Button from '@tod-workspace/ui/components/Button';
import Field, {
  FieldDescription,
  FieldLabel,
} from '@tod-workspace/ui/components/Field';
import Switch from '@tod-workspace/ui/components/Switch';
import Textarea from '@tod-workspace/ui/components/Textarea';
import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';
import { useId, useState } from 'react';

import type { Batch, Submission } from '@/api/types';

import ConfirmDialog from '@/components/ConfirmDialog';
import ImageTotal from '@/components/ImageTotal';
import NumberField from '@/components/NumberField';
import Pane from '@/components/Pane';
import ReferencePicture from '@/components/ReferencePicture';
import { editScope } from '@/lib/batch';
import { STATUS_LABEL } from '@/lib/labels';
import { useSnapshot, useStudio } from '@/state/StudioProvider';
import { useBatchDraft } from '@/state/useBatchDraft';
import DynamicPrompts from '@/steps/settings/prompts/DynamicPrompts';
import ReferenceField from '@/steps/settings/prompts/ReferenceField';
import TemplateActions from '@/steps/settings/prompts/TemplateActions';
import { usePromptCheck } from '@/steps/settings/prompts/usePromptCheck';
import {
  reportDroppedUpload,
  useReferenceUpload,
} from '@/steps/settings/prompts/useReferenceUpload';
import UserPromptTextarea from '@/steps/settings/prompts/UserPromptTextarea';

interface Replacement {
  field: 'systemPrompt' | 'userPrompt';
  text: string;
}

export interface PromptsSectionProps {
  batch: Batch;
}

const PromptsSection = ({ batch }: PromptsSectionProps) => {
  const { client, draftStore } = useStudio();
  const { templates } = useSnapshot();
  const { change, editable, prompts, refuseInvalid, scope, settings, submit } =
    useBatchDraft(batch);
  const [previewing, setPreviewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [replacement, setReplacement] = useState<Replacement | null>(null);
  const [replacing, setReplacing] = useState(false);
  const fieldId = useId();
  const { status } = batch;
  const { imagesPerPrompt, promptCount, systemPrompt, userPrompt } = settings;
  const usesBuiltIn = systemPrompt.trim() === '';
  const generates = settings.promptMode === 'generate';
  const submission: Submission = generates
    ? { work: 'prompts' }
    : { work: 'images', promptIds: null };
  const submitLabel = !generates
    ? '開始生圖'
    : status.kind === 'review'
      ? '重新產生整批'
      : '產生提示詞';

  /** Asks the client, because a result can arrive before this renders a lock. */
  const acceptsResult = () => {
    const snapshot = client.getSnapshot();
    return (
      snapshot.connection !== 'connecting' &&
      snapshot.batches.some(
        ({ id, settings: saved, status: latest }) =>
          id === batch.id && editScope(latest, saved) === 'everything'
      ) &&
      !draftStore.getSubmission(batch.id).running
    );
  };

  const upload = useReferenceUpload(reference => {
    if (acceptsResult()) change({ reference });
    else reportDroppedUpload();
  });
  const check = usePromptCheck(
    settings,
    settings.dynamicPrompts && (scope === 'everything' || previewing)
  );

  const blockedReason =
    generates && upload.uploadingName
      ? '正在上傳參考圖，完成後才能送出。'
      : check.blocksSubmit
        ? '使用者提示詞有語法錯誤，修正後才能送出。'
        : null;

  const send = () => {
    if (!blockedReason) void submit(submission);
  };

  const isTyped = (kind: 'system' | 'user', text: string) =>
    text.trim() !== '' &&
    !templates.some(
      template => template.kind === kind && template.text === text
    );

  const askToReplace = (next: Replacement) => {
    setReplacement(next);
    setReplacing(true);
  };

  const replaceSystemPrompt = (text: string) => {
    if (isTyped('system', systemPrompt)) {
      askToReplace({ field: 'systemPrompt', text });
    } else {
      change({ systemPrompt: text });
    }
  };

  const replaceUserPrompt = (text: string) => {
    if (isTyped('user', userPrompt)) {
      askToReplace({ field: 'userPrompt', text });
    } else {
      change({ userPrompt: text });
    }
  };

  const drawnPrompts = generates ? promptCount : 1;
  const note =
    generates && !settings.drawAfterPrompts ? (
      <p className='text-[0.8rem] text-muted-foreground'>
        產生 {promptCount} 則，確認後才開始生圖
      </p>
    ) : (
      <ImageTotal
        batchId={batch.id}
        imagesPerPrompt={imagesPerPrompt}
        prompts={drawnPrompts}
        total={drawnPrompts * imagesPerPrompt}
      />
    );

  const footer =
    scope === 'everything' ? (
      <>
        <Button
          disabled={!editable || blockedReason !== null}
          size='lg'
          onClick={() => {
            if (prompts.length === 0) send();
            else if (!refuseInvalid(submission)) setConfirming(true);
          }}
        >
          {submitLabel}
        </Button>
        <p
          className={
            blockedReason ? 'text-[0.8rem] text-muted-foreground' : 'sr-only'
          }
          role='status'
        >
          {blockedReason}
        </p>
        {!blockedReason && note}
      </>
    ) : (
      <p className='text-[0.8rem] text-muted-foreground'>
        批次的狀態是「{STATUS_LABEL[status.kind]}」，
        {scope === 'prompts'
          ? '基座只能查看。要調整後再畫，請到「提示詞與設定」。'
          : '設定只能查看。'}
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
              htmlFor={`${fieldId}-systemPrompt`}
            >
              系統提示詞
            </FieldLabel>
            <TemplateActions
              disabled={!editable}
              kind='system'
              label='系統提示詞'
              text={systemPrompt}
              onChoose={replaceSystemPrompt}
            />
          </div>
          <Textarea
            aria-describedby={usesBuiltIn ? `${fieldId}-built-in` : undefined}
            className='max-h-40 min-h-24 resize-none leading-relaxed'
            disabled={!editable}
            id={`${fieldId}-systemPrompt`}
            value={systemPrompt}
            onChange={event => change({ systemPrompt: event.target.value })}
          />
          {usesBuiltIn && (
            <FieldDescription id={`${fieldId}-built-in`}>
              沒有填寫時，使用內建的系統提示詞。
            </FieldDescription>
          )}
        </Field>
      )}

      <Field>
        <div className='flex items-end justify-between gap-2'>
          <FieldLabel
            className='pb-1 text-[0.8rem]'
            htmlFor={`${fieldId}-userPrompt`}
          >
            使用者提示詞
          </FieldLabel>
          <TemplateActions
            disabled={!editable}
            kind='user'
            label='使用者提示詞'
            text={userPrompt}
            onChoose={replaceUserPrompt}
          />
        </div>
        <UserPromptTextarea
          check={check}
          disabled={!editable}
          id={`${fieldId}-userPrompt`}
          value={userPrompt}
          onValueChange={text => change({ userPrompt: text })}
        />
      </Field>

      {generates && (
        <div className='grid grid-cols-[minmax(0,1fr)_7rem] gap-3'>
          <ReferenceField
            disabled={!editable}
            reference={settings.reference}
            upload={upload}
            onRemove={() => change({ reference: null })}
          />
          <Field>
            <FieldLabel htmlFor={`${fieldId}-count`}>則數</FieldLabel>
            <NumberField
              disabled={!editable}
              id={`${fieldId}-count`}
              label='則數'
              min={1}
              value={promptCount}
              onValueChange={next => change({ promptCount: next })}
            />
          </Field>
        </div>
      )}

      {!generates && settings.reference && (
        <div className='flex items-center gap-3'>
          <ReferencePicture reference={settings.reference} />
          <div className='min-w-0 text-[0.8rem] leading-relaxed'>
            <h3 className='font-medium'>參考圖</h3>
            <p className='truncate' title={settings.reference.fileName}>
              {settings.reference.fileName}
            </p>
            <p className='text-muted-foreground'>
              「直接使用」模式不使用參考圖，只顯示來比較。
            </p>
          </div>
        </div>
      )}

      <DynamicPrompts
        check={check}
        disabled={!editable}
        previewing={previewing}
        settings={settings}
        onChange={change}
        onPreviewingChange={setPreviewing}
      />

      {generates && (
        <div className='flex flex-col gap-3'>
          <div className='flex min-h-7 items-center gap-2'>
            <Switch
              aria-describedby={`${fieldId}-automatic-help`}
              checked={settings.drawAfterPrompts}
              disabled={!editable}
              id={`${fieldId}-automatic`}
              onCheckedChange={checked => change({ drawAfterPrompts: checked })}
            />
            <label
              className='text-[0.8rem] font-medium'
              htmlFor={`${fieldId}-automatic`}
            >
              產生後自動開始生圖
            </label>
          </div>
          <p
            className='text-xs leading-4 text-muted-foreground'
            id={`${fieldId}-automatic-help`}
          >
            開啟時，每一則都用基座的設定畫完。之後仍可以逐組調整再畫。
          </p>
        </div>
      )}

      <ConfirmDialog
        confirmLabel={submitLabel}
        description={`目前的 ${prompts.length} 則提示詞會被捨棄，不能復原。`}
        open={confirming}
        title='捨棄現有的提示詞？'
        onConfirm={send}
        onOpenChange={setConfirming}
      />
      <ConfirmDialog
        confirmLabel='取代'
        description='欄位裡目前的文字會被蓋掉，不能復原。'
        open={replacing}
        returnFocusId={`${fieldId}-${replacement?.field}`}
        title='取代目前的提示詞？'
        onConfirm={() => {
          if (replacement && acceptsResult()) {
            change({ [replacement.field]: replacement.text });
          }
        }}
        onOpenChange={setReplacing}
      />
    </Pane>
  );
};

export default PromptsSection;
