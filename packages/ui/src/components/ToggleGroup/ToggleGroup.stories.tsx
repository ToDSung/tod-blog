import type { Meta, StoryObj } from '@storybook/react-vite';

import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';

const meta = {
  title: 'Components/ToggleGroup',
  component: ToggleGroup,
  argTypes: {
    size: { control: 'select', options: ['sm', 'md', 'lg'] },
  },
  args: {
    'aria-label': 'View',
    defaultValue: 'list',
    size: 'md',
    type: 'single',
  },
  render: args => (
    <ToggleGroup {...args}>
      <ToggleGroupItem value='list'>List</ToggleGroupItem>
      <ToggleGroupItem value='grid'>Grid</ToggleGroupItem>
    </ToggleGroup>
  ),
} satisfies Meta<typeof ToggleGroup>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Outline: Story = {
  args: {
    'aria-label': 'Topics',
    defaultValue: ['design', 'marketing'],
    type: 'multiple',
    variant: 'outline',
  },
  render: args => (
    <ToggleGroup {...args} className='w-80'>
      <ToggleGroupItem value='design'>Design</ToggleGroupItem>
      <ToggleGroupItem value='engineering'>Engineering</ToggleGroupItem>
      <ToggleGroupItem value='marketing'>Marketing</ToggleGroupItem>
      <ToggleGroupItem value='research'>Research</ToggleGroupItem>
      <ToggleGroupItem value='support'>Support</ToggleGroupItem>
    </ToggleGroup>
  ),
};

export const Disabled: Story = {
  args: { disabled: true },
};
