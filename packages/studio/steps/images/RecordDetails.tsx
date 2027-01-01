import type { ImageRecord, StageRecord } from '@/api/types';
import type { ReactNode } from 'react';

import { STAGE_LABEL } from '@/lib/labels';
import { formatSize } from '@/lib/stages';

type Row = [label: string, value: ReactNode];

const loraRow = ({ loras }: StageRecord): Row => [
  '實際套用的 LoRA',
  loras.length === 0 ? (
    '沒有套用 LoRA'
  ) : (
    <ul className='flex flex-col gap-1'>
      {loras.map(({ drawn, lora, weight }, index) => (
        <li key={`${index}-${lora}`}>
          <span className='font-mono wrap-anywhere'>
            {lora} {weight}
          </span>
          {drawn && '（抽中）'}
        </li>
      ))}
    </ul>
  ),
];

const samplingRows = (stage: StageRecord): Row[] => [
  ['steps', stage.steps],
  ['CFG', stage.cfg],
  ['sampler', stage.sampler],
  ['scheduler', stage.scheduler],
];

/** Without a second stage, one group that needs no title. */
const recordGroups = (
  record: ImageRecord
): { rows: Row[]; title: string | null }[] => {
  const { secondStage } = record;
  const template: Row[] =
    record.template === record.prompt
      ? []
      : [['範本原文', record.template || '無']];
  const modelRow = (stage: StageRecord): Row => [
    '模型組合',
    stage.modelSetName,
  ];
  const size: Row = ['尺寸', formatSize(record)];
  const shared: Row[] = [
    ['負面提示詞', record.negativePrompt || '無'],
    ['取樣的 seed', record.samplingSeed],
    ['LoRA 抽選的 seed', record.loraSeed],
    ['動態提示詞的 seed', record.dynamicSeed ?? '沒有使用'],
  ];
  if (!secondStage) {
    return [
      {
        title: null,
        rows: [
          loraRow(record),
          ...template,
          modelRow(record),
          size,
          ...samplingRows(record),
          ...shared,
        ],
      },
    ];
  }
  return [
    {
      title: STAGE_LABEL.first,
      rows: [loraRow(record), modelRow(record), size, ...samplingRows(record)],
    },
    {
      title: STAGE_LABEL.second,
      rows: [
        loraRow(secondStage),
        modelRow(secondStage),
        ['放大倍率', `${secondStage.upscale} 倍`],
        ['最後的尺寸', formatSize(record, secondStage.upscale)],
        ...samplingRows(secondStage),
        ['denoise', secondStage.denoise],
      ],
    },
    { title: '兩段共用', rows: [...template, ...shared] },
  ];
};

export interface RecordDetailsProps {
  /** Counts from 1, as the label of the thumbnail does. */
  place: number;
  record: ImageRecord;
}

const RecordDetails = ({ place, record }: RecordDetailsProps) => {
  return (
    <>
      <div className='flex flex-col gap-1.5'>
        <h3 className='text-sm font-semibold'>第 {place} 張的紀錄</h3>
        <p className='text-sm leading-relaxed wrap-anywhere whitespace-pre-wrap'>
          {record.prompt}
        </p>
      </div>
      {recordGroups(record).map(({ rows, title }) => (
        <div
          key={title}
          aria-label={title ?? undefined}
          className='flex flex-col gap-1.5'
          role={title ? 'group' : undefined}
        >
          {title && <h4 className='text-sm font-semibold'>{title}</h4>}
          <dl className='grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.8rem] leading-relaxed'>
            {rows.map(([label, value]) => (
              <div key={label} className='col-span-2 grid grid-cols-subgrid'>
                <dt className='text-muted-foreground'>{label}</dt>
                <dd className='wrap-anywhere whitespace-pre-wrap tabular-nums'>
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </>
  );
};

export default RecordDetails;
