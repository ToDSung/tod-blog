'use client';

import type { ReferenceImage } from '@/api/types';

import PictureButton from '@/components/PictureButton';
import { useStudio } from '@/state/StudioProvider';

export interface ReferencePictureProps {
  reference: ReferenceImage;
}

const ReferencePicture = ({ reference }: ReferencePictureProps) => {
  const { client } = useStudio();

  return (
    <PictureButton
      className='h-16 w-24 bg-muted'
      name='參考圖'
      src={client.referenceUrl(reference.id)}
    />
  );
};

export default ReferencePicture;
