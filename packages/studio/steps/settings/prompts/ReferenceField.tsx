'use client';

import Field, { FieldError } from '@tod-workspace/ui/components/Field';
import Spinner from '@tod-workspace/ui/components/Spinner';
import FileUpload from '@tod-workspace/ui/composed/FileUpload';
import { useId } from 'react';

import type { ReferenceImage } from '@/api/types';
import type { ReferenceUpload } from '@/steps/settings/prompts/useReferenceUpload';

import ReferencePicture from '@/components/ReferencePicture';

export interface ReferenceFieldProps {
  disabled: boolean;
  reference: ReferenceImage | null;
  upload: ReferenceUpload;
  onRemove: () => void;
}

const ReferenceField = ({
  disabled,
  reference,
  upload,
  onRemove,
}: ReferenceFieldProps) => {
  const labelId = useId();
  const { cancel, error, start, uploadingName } = upload;
  const uploading = uploadingName !== null;

  return (
    <Field>
      <span
        className='mb-1 text-[0.8rem] leading-snug font-medium'
        id={labelId}
      >
        參考圖
      </span>
      {/* FileUpload ignores files outside `accept` without a word, so the upload checks the type. */}
      <div className='flex items-start gap-3'>
        {reference && !uploading && <ReferencePicture reference={reference} />}
        <FileUpload
          aria-describedby={labelId}
          className='min-w-0 flex-1'
          disabled={disabled}
          fileName={uploadingName ?? reference?.fileName}
          removeLabel={uploading ? '取消上傳' : '移除參考圖'}
          onFileSelect={start}
          onRemove={uploading ? cancel : onRemove}
        >
          上傳 PNG、JPEG 或 WebP
        </FileUpload>
      </div>
      <p
        className={
          uploading
            ? 'flex items-center gap-1.5 text-xs leading-4 text-muted-foreground'
            : 'sr-only'
        }
        role='status'
      >
        {uploading && (
          <>
            <Spinner aria-hidden className='size-3.5' />
            正在上傳…
          </>
        )}
      </p>
      <FieldError>{error}</FieldError>
    </Field>
  );
};

export default ReferenceField;
