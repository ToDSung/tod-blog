import type { Meta, StoryObj } from '@storybook/react-vite';

import Spinner from '@tod-workspace/ui/components/Spinner';

const meta = {
  title: 'Components/Spinner',
  component: Spinner,
} satisfies Meta<typeof Spinner>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
