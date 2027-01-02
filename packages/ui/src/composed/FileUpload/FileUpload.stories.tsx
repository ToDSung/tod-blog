import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FileUploadProps } from '@tod-workspace/ui/composed/FileUpload';

import FileUpload from '@tod-workspace/ui/composed/FileUpload';

const InteractiveFileUpload = ({
  fileName: initialFileName,
  ...props
}: FileUploadProps) => {
  const [fileName, setFileName] = useState(initialFileName);

  return (
    <FileUpload
      {...props}
      fileName={fileName}
      onFileSelect={file => setFileName(file.name)}
      onRemove={() => setFileName(undefined)}
    />
  );
};

const meta = {
  title: 'Composed/FileUpload',
  component: FileUpload,
  args: {
    accept: 'application/pdf',
    children: 'Upload a PDF',
    className: 'w-60',
    removeLabel: 'Remove file',
    onFileSelect: () => {},
    onRemove: () => {},
  },
  render: args => <InteractiveFileUpload {...args} />,
} satisfies Meta<typeof FileUpload>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Selected: Story = {
  args: { fileName: 'quarterly-report-final-version-2026.pdf' },
};

export const Disabled: Story = {
  args: { disabled: true },
};
