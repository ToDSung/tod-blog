import type { Meta, StoryObj } from '@storybook/react-vite';

import Stepper, { StepperItem } from '@tod-workspace/ui/composed/Stepper';

const meta = {
  title: 'Composed/Stepper',
  component: Stepper,
  args: { 'aria-label': 'Checkout' },
  render: args => (
    <Stepper {...args}>
      <StepperItem>Cart</StepperItem>
      <StepperItem current>Shipping</StepperItem>
      <StepperItem>Payment</StepperItem>
      <StepperItem disabled>Review</StepperItem>
    </Stepper>
  ),
} satisfies Meta<typeof Stepper>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};
