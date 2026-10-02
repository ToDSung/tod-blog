import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import Command, {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@tod-workspace/ui/components/Command';

const renderCommand = () =>
  render(
    <Command label='Command menu'>
      <CommandInput />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        <CommandGroup heading='Go to'>
          <CommandItem>Home</CommandItem>
          <CommandItem>Posts</CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading='Theme'>
          <CommandItem>Dark</CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>
  );

const input = () => screen.getByRole('combobox', { name: 'Command menu' });

const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);

describe('Command', () => {
  it('filters the items as the user types and shows the empty message when none match', async () => {
    renderCommand();
    expect(screen.getAllByRole('option')).toHaveLength(3);

    await userEvent.type(input(), 'pos');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option', { name: 'Posts' })).toBeVisible();
    expect(screen.queryByText('No results found.')).not.toBeInTheDocument();

    await userEvent.type(input(), 'zzz');
    expect(screen.queryByRole('option')).not.toBeInTheDocument();
    expect(screen.getByText('No results found.')).toBeVisible();
  });

  it('draws the panel inside the 1px ring shared with the other surfaces', () => {
    renderCommand();

    expect(slot('command')).toHaveClass('ring-1', 'ring-foreground/10');
  });

  it('styles its rows and separator like the menu surfaces', () => {
    renderCommand();

    expect(screen.getByRole('option', { name: 'Home' })).toHaveClass(
      'rounded-md',
      'px-1.5',
      'py-1',
      'data-selected:bg-accent',
      'data-selected:text-accent-foreground'
    );
    expect(slot('command-group')).toHaveClass(
      '**:[[cmdk-group-heading]]:px-1.5',
      '**:[[cmdk-group-heading]]:py-1'
    );
    expect(screen.getByRole('separator')).toHaveClass('pointer-events-none');
  });

  it('sets the search field in a tinted InputGroup behind a leading icon', () => {
    renderCommand();
    const group = input().closest('[data-slot="input-group"]');

    expect(group).toHaveClass('border-input/30', 'bg-input/30');
    expect(
      group?.querySelector('[data-slot="input-group-addon"] svg')
    ).toBeInTheDocument();
  });

  it('keeps the search field at 16px below the md breakpoint, with a muted placeholder', () => {
    renderCommand();

    expect(input()).toHaveClass(
      'px-2.5',
      'text-base',
      'md:text-sm',
      'placeholder:text-muted-foreground'
    );
  });

  it('forwards the remaining props onto the search field', () => {
    render(
      <Command label='Command menu'>
        <CommandInput placeholder='Search posts' />
      </Command>
    );

    expect(input()).toHaveAttribute('placeholder', 'Search posts');
  });

  it('forwards a caller-supplied className alongside the base classes', () => {
    render(
      <Command className='command-class' label='Command menu'>
        <CommandInput className='input-class' />
        <CommandList className='list-class'>
          <CommandGroup className='group-class'>
            <CommandItem className='item-class'>Home</CommandItem>
          </CommandGroup>
          <CommandSeparator alwaysRender className='separator-class' />
        </CommandList>
      </Command>
    );

    expect(slot('command')).toHaveClass('command-class', 'bg-popover');
    expect(input()).toHaveClass('input-class', 'outline-hidden');
    expect(screen.getByRole('listbox')).toHaveClass('list-class', 'max-h-72');
    expect(slot('command-group')).toHaveClass('group-class', 'p-1');
    expect(screen.getByRole('option', { name: 'Home' })).toHaveClass(
      'item-class',
      'text-sm'
    );
    expect(screen.getByRole('separator')).toHaveClass(
      'separator-class',
      'bg-border'
    );
  });

  it('forwards a caller-supplied className on the empty message', () => {
    render(
      <Command label='Command menu'>
        <CommandList>
          <CommandEmpty className='empty-class'>No results found.</CommandEmpty>
        </CommandList>
      </Command>
    );

    expect(screen.getByText('No results found.')).toHaveClass(
      'empty-class',
      'text-center'
    );
  });
});

describe('CommandDialog', () => {
  it('names the dialog with a visually hidden default title and description', async () => {
    render(<CommandDialog defaultOpen />);

    const dialog = await screen.findByRole('dialog');

    expect(dialog).toHaveAccessibleName('Command Palette');
    expect(dialog).toHaveAccessibleDescription(
      'Search for a command to run...'
    );
    expect(slot('dialog-header')).toHaveClass('sr-only');
  });

  it('takes a custom title and description', async () => {
    render(
      <CommandDialog
        defaultOpen
        description='Jump to a post or a page.'
        title='Search the blog'
      />
    );

    const dialog = await screen.findByRole('dialog');

    expect(dialog).toHaveAccessibleName('Search the blog');
    expect(dialog).toHaveAccessibleDescription('Jump to a post or a page.');
  });

  it('leaves no title on the page while closed', () => {
    render(<CommandDialog />);

    expect(screen.queryByText('Command Palette')).not.toBeInTheDocument();
  });

  it('has no close button', async () => {
    render(<CommandDialog defaultOpen />);

    await screen.findByRole('dialog');

    expect(
      screen.queryByRole('button', { name: 'Close' })
    ).not.toBeInTheDocument();
  });

  it('renders its children inside the dialog', async () => {
    render(
      <CommandDialog defaultOpen>
        <Command label='Command menu'>
          <CommandInput />
        </Command>
      </CommandDialog>
    );

    expect(
      within(await screen.findByRole('dialog')).getByRole('combobox')
    ).toBe(input());
  });

  it('anchors the content to the top third without padding', async () => {
    render(<CommandDialog defaultOpen />);

    const dialog = await screen.findByRole('dialog');

    expect(dialog).toHaveClass(
      'top-1/3',
      'translate-y-0',
      'overflow-hidden',
      'p-0'
    );
    expect(dialog).not.toHaveClass('top-1/2');
    expect(dialog).not.toHaveClass('-translate-y-1/2');
    expect(dialog).not.toHaveClass('p-4');
  });
});
