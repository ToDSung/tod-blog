'use client';

import IconButton from '@tod-workspace/ui/components/IconButton';
import Textarea from '@tod-workspace/ui/components/Textarea';
import { RefreshCwIcon, XIcon } from 'lucide-react';

export interface PromptRowProps {
  deleteId: string;
  /** Turns off the delete button. Names the element that says why. */
  deleteRefusalId?: string;
  editable: boolean;
  fieldId: string;
  place: number;
  regenerated: boolean;
  text: string;
  onChange: (text: string) => void;
  onDelete: () => void;
  onFocus: () => void;
  /** Without it, the prompt cannot be written again. */
  onRegenerate?: () => void;
}

const PromptRow = ({
  deleteId,
  deleteRefusalId,
  editable,
  fieldId,
  place,
  regenerated,
  text,
  onChange,
  onDelete,
  onFocus,
  onRegenerate,
}: PromptRowProps) => {
  const markId = `${fieldId}-regenerated`;

  return (
    <>
      <div className='flex flex-col gap-1'>
        <Textarea
          aria-describedby={regenerated ? markId : undefined}
          aria-label={`第 ${place} 則提示詞`}
          className='leading-relaxed'
          disabled={!editable}
          id={fieldId}
          value={text}
          onChange={event => onChange(event.target.value)}
          onFocus={onFocus}
        />
        {regenerated && (
          <p className='text-[0.8rem] text-info' id={markId}>
            已重新產生
          </p>
        )}
      </div>
      <div className='flex flex-col'>
        {onRegenerate && (
          <IconButton
            aria-disabled={!editable}
            aria-label={`重新產生第 ${place} 則`}
            className='aria-disabled:opacity-50'
            size='sm'
            variant='ghost'
            onClick={onRegenerate}
          >
            <RefreshCwIcon />
          </IconButton>
        )}
        <IconButton
          aria-describedby={deleteRefusalId}
          aria-disabled={deleteRefusalId !== undefined}
          aria-label={`刪除第 ${place} 則`}
          className='aria-disabled:opacity-50'
          disabled={!editable}
          id={deleteId}
          size='sm'
          variant='ghost'
          onClick={() => {
            if (!deleteRefusalId) onDelete();
          }}
        >
          <XIcon />
        </IconButton>
      </div>
    </>
  );
};

export default PromptRow;
