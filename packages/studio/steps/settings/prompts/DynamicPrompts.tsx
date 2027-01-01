'use client';

import Button from '@tod-workspace/ui/components/Button';
import Switch from '@tod-workspace/ui/components/Switch';
import { cn } from 'cn';
import { useId, useRef } from 'react';

import type { BatchSettings } from '@/api/types';
import type { PromptCheck } from '@/steps/settings/prompts/usePromptCheck';

import SeedField from '@/components/SeedField';

const SYNTAX_HELP = [
  { syntax: '{a|b}', meaning: '隨機選一項' },
  { syntax: '{3::a|b}', meaning: 'a 的權重是 3，沒有寫的是 1' },
  { syntax: '__name__', meaning: '從同名的 wildcard 文字檔隨機選一行' },
];

export interface DynamicPromptsProps {
  check: PromptCheck;
  disabled: boolean;
  previewing: boolean;
  settings: BatchSettings;
  onChange: (settings: Partial<BatchSettings>) => void;
  onPreviewingChange: (previewing: boolean) => void;
}

const DynamicPrompts = ({
  check,
  disabled,
  previewing,
  settings,
  onChange,
  onPreviewingChange,
}: DynamicPromptsProps) => {
  const switchId = useId();
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const { current, draw, error, invalid, running, texts } = check;
  const { dynamicPrompts, dynamicSeed } = settings;

  /** The button goes away when the check starts. */
  const tryAgain = () => {
    previewButtonRef.current?.focus();
    draw();
  };

  const previewNote = () => {
    if (error) return '沒有更新預覽。';
    if (invalid && current) return '修正語法後才能預覽。';
    if (!texts || running) return '正在展開…';
    if (!current) return '內容已修改，正在更新預覽。';
    return dynamicSeed.mode === 'fixed'
      ? 'seed 固定，所以 5 個結果都相同。'
      : '隨機展開的 5 個結果：';
  };

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex min-h-7 items-center gap-2'>
        <Switch
          checked={dynamicPrompts}
          disabled={disabled}
          id={switchId}
          onCheckedChange={checked => onChange({ dynamicPrompts: checked })}
        />
        <label className='text-[0.8rem] font-medium' htmlFor={switchId}>
          動態提示詞
        </label>
        {dynamicPrompts && (
          <Button
            ref={previewButtonRef}
            aria-expanded={previewing}
            className='ml-auto'
            size='sm'
            variant='outline'
            onClick={() => onPreviewingChange(!previewing)}
          >
            {previewing ? '收起預覽' : '預覽 5 個展開結果'}
          </Button>
        )}
      </div>
      {!dynamicPrompts && (
        <p className='text-xs leading-4 text-muted-foreground'>
          關閉時，大括號與底線會原樣送出。
        </p>
      )}
      {dynamicPrompts && (
        <>
          <dl className='grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs leading-4 text-muted-foreground'>
            {SYNTAX_HELP.map(({ meaning, syntax }) => (
              <div
                key={syntax}
                className='col-span-full grid grid-cols-subgrid'
              >
                <dt className='font-mono text-foreground'>{syntax}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
          {error && (
            <div className='flex items-center gap-2'>
              <p className='text-xs leading-4 text-destructive' role='alert'>
                沒有檢查到提示詞的語法：{error}
              </p>
              <Button size='sm' variant='outline' onClick={tryAgain}>
                再試一次
              </Button>
            </div>
          )}
          {previewing && (
            <section
              aria-label='展開結果'
              className='flex flex-col gap-1.5 rounded-lg bg-muted/50 px-3 py-2.5 text-[0.8rem] leading-relaxed'
            >
              <div className='flex items-center justify-between gap-2'>
                <p className='text-muted-foreground' role='status'>
                  {previewNote()}
                </p>
                <Button
                  disabled={!texts || !current}
                  size='sm'
                  variant='ghost'
                  onClick={draw}
                >
                  再抽一次
                </Button>
              </div>
              {texts && (
                <ol
                  className={cn(
                    'flex max-w-[40ic] list-decimal flex-col gap-1 pl-5',
                    !current && 'opacity-50'
                  )}
                >
                  {texts.map((text, index) => (
                    <li
                      key={index}
                      className='wrap-break-word whitespace-pre-wrap'
                    >
                      {text.trim() ? text : '（空白）'}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
          <SeedField
            disabled={disabled}
            label='動態提示詞的 seed'
            randomLabel='每次展開時隨機'
            seed={dynamicSeed}
            onChange={seed => onChange({ dynamicSeed: seed })}
          />
        </>
      )}
    </div>
  );
};

export default DynamicPrompts;
