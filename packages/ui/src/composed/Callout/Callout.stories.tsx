import type { Meta, StoryObj } from '@storybook/react-vite';

import Callout from '@tod-workspace/ui/composed/Callout';

const meta = {
  title: 'Composed/Callout',
  component: Callout,
  argTypes: {
    variant: {
      control: 'select',
      options: ['info', 'tip', 'warning', 'danger'],
    },
  },
  args: {
    children: (
      <p>
        Drafts stay private until you publish them from the{' '}
        <a href='#settings'>settings page</a>.
      </p>
    ),
    className: 'w-96',
    title: 'Note',
    variant: 'info',
  },
} satisfies Meta<typeof Callout>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Tip: Story = {
  args: {
    children: (
      <>
        <p>Two shortcuts speed up editing:</p>
        <ul>
          <li>Press Ctrl+K to add a link.</li>
          <li>Press Ctrl+S to save a draft.</li>
        </ul>
      </>
    ),
    title: 'Tip',
    variant: 'tip',
  },
};

export const Warning: Story = {
  args: {
    children: <p>Changing the slug breaks existing links to this post.</p>,
    title: 'Warning',
    variant: 'warning',
  },
};

export const Danger: Story = {
  args: {
    children: <p>Deleting a post also deletes its comments.</p>,
    title: 'Danger',
    variant: 'danger',
  },
};
