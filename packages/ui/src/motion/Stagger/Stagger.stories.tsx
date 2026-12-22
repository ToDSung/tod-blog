import type { Meta, StoryObj } from '@storybook/react-vite';

import FadeIn from '@tod-workspace/ui/motion/FadeIn';
import Stagger from '@tod-workspace/ui/motion/Stagger';

const meta = {
  title: 'Motion/Stagger',
  component: Stagger,
  render: args => (
    <Stagger {...args}>
      {['Write the post', 'Review the draft', 'Publish'].map(step => (
        <FadeIn key={step} className='rounded-lg bg-muted p-4 text-sm'>
          {step}
        </FadeIn>
      ))}
    </Stagger>
  ),
  args: {
    className: 'grid w-80 gap-2',
  },
} satisfies Meta<typeof Stagger>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
