import {
  FileTextIcon,
  HomeIcon,
  MoonIcon,
  SunIcon,
  UserIcon,
} from 'lucide-react';
import { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react-vite';

import Button from '@tod-workspace/ui/components/Button';
import Command, {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@tod-workspace/ui/components/Command';

const CommandBody = () => (
  <>
    <CommandInput placeholder='Type a command or search…' />
    <CommandList>
      <CommandEmpty>No results found.</CommandEmpty>
      <CommandGroup heading='Go to'>
        <CommandItem>
          <HomeIcon />
          Home
        </CommandItem>
        <CommandItem>
          <FileTextIcon />
          Posts
        </CommandItem>
        <CommandItem disabled>
          <UserIcon />
          About
        </CommandItem>
      </CommandGroup>
      <CommandSeparator />
      <CommandGroup heading='Theme'>
        <CommandItem>
          <SunIcon />
          Light
        </CommandItem>
        <CommandItem>
          <MoonIcon />
          Dark
        </CommandItem>
      </CommandGroup>
    </CommandList>
  </>
);

const DialogDemo = () => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button variant='outline' onClick={() => setOpen(true)}>
        Open command palette
      </Button>
      <CommandDialog
        description='Jump to a page or switch the theme.'
        open={open}
        title='Command palette'
        onOpenChange={setOpen}
      >
        <Command label='Command palette'>
          <CommandBody />
        </Command>
      </CommandDialog>
    </>
  );
};

const meta = {
  title: 'Components/Command',
  component: Command,
  args: {
    className: 'max-w-sm',
    label: 'Command menu',
  },
  render: args => (
    <Command {...args}>
      <CommandBody />
    </Command>
  ),
} satisfies Meta<typeof Command>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Empty: Story = {
  render: args => (
    <Command {...args}>
      <CommandInput placeholder='Type a command or search…' />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
      </CommandList>
    </Command>
  ),
};

export const InDialog: Story = {
  render: () => <DialogDemo />,
};
