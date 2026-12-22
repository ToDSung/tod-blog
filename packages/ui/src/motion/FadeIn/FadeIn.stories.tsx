import type { Meta, StoryObj } from '@storybook/react-vite';

import FadeIn from '@tod-workspace/ui/motion/FadeIn';

const meta = {
  title: 'Motion/FadeIn',
  component: FadeIn,
  args: {
    children: 'Fades in and settles into place once it scrolls into view.',
    className: 'w-80 rounded-lg bg-muted p-4 text-sm',
  },
} satisfies Meta<typeof FadeIn>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
