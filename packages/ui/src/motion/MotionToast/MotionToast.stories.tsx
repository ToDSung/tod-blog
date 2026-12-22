import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import Button from '@tod-workspace/ui/components/Button';
import MotionToast, {
  MotionToastDescription,
  MotionToastProvider,
  MotionToastTitle,
} from '@tod-workspace/ui/motion/MotionToast';

const ToastDemo = () => {
  const [open, setOpen] = useState(false);

  return (
    <MotionToastProvider>
      <Button variant='outline' onClick={() => setOpen(true)}>
        Publish post
      </Button>
      <MotionToast open={open} onOpenChange={setOpen}>
        <MotionToastTitle>Post published</MotionToastTitle>
        <MotionToastDescription>
          It is now visible to every reader.
        </MotionToastDescription>
      </MotionToast>
    </MotionToastProvider>
  );
};

const meta = {
  title: 'Motion/MotionToast',
  component: MotionToast,
  args: { open: false },
  render: () => <ToastDemo />,
} satisfies Meta<typeof MotionToast>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
