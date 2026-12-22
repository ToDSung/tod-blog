import type { Meta, StoryObj } from '@storybook/react-vite';
import type { MotionTabsListProps } from '@tod-workspace/ui/motion/MotionTabs';

import MotionTabs, {
  MotionTabsContent,
  MotionTabsList,
  MotionTabsTrigger,
} from '@tod-workspace/ui/motion/MotionTabs';

const renderTabs = (variant: MotionTabsListProps['variant']) => (
  <MotionTabs className='w-80' defaultValue='preview'>
    <MotionTabsList variant={variant}>
      <MotionTabsTrigger value='preview'>Preview</MotionTabsTrigger>
      <MotionTabsTrigger value='code'>Code</MotionTabsTrigger>
      <MotionTabsTrigger value='docs'>Docs</MotionTabsTrigger>
    </MotionTabsList>
    <MotionTabsContent value='preview'>
      The rendered component.
    </MotionTabsContent>
    <MotionTabsContent value='code'>
      The source that renders it.
    </MotionTabsContent>
    <MotionTabsContent value='docs'>Notes on when to use it.</MotionTabsContent>
  </MotionTabs>
);

const meta = {
  title: 'Motion/MotionTabs',
  component: MotionTabs,
  render: () => renderTabs('default'),
} satisfies Meta<typeof MotionTabs>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Line: Story = {
  render: () => renderTabs('line'),
};
