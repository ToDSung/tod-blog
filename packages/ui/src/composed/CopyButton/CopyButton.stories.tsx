import type { Meta, StoryObj } from '@storybook/react-vite';

import CopyButton from '@tod-workspace/ui/composed/CopyButton';

const meta = {
  title: 'Composed/CopyButton',
  component: CopyButton,
  argTypes: {
    size: { control: 'select', options: ['sm', 'md', 'lg'] },
  },
  args: {
    size: 'md',
    value: 'pnpm add @tod-workspace/ui',
  },
} satisfies Meta<typeof CopyButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
