import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import Button from '@tod-workspace/ui/components/Button';
import DropdownMenu, {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@tod-workspace/ui/components/DropdownMenu';

const renderOpenMenu = async () => {
  render(
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant='outline'>Open menu</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Actions</DropdownMenuLabel>
        <DropdownMenuItem>Profile</DropdownMenuItem>
        <DropdownMenuItem>Settings</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant='destructive'>Delete</DropdownMenuItem>
        <DropdownMenuRadioGroup value='name'>
          <DropdownMenuRadioItem value='name'>By name</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value='date'>By date</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  await userEvent.click(screen.getByRole('button', { name: 'Open menu' }));

  return screen.findByRole('menu');
};

describe('DropdownMenu', () => {
  it('opens on trigger click', async () => {
    expect(await renderOpenMenu()).toBeVisible();
  });

  it('aligns the panel to the trigger start inside a 1px ring', async () => {
    const menu = await renderOpenMenu();

    expect(menu).toHaveAttribute('data-align', 'start');
    expect(menu).toHaveClass('min-w-36', 'p-1', 'ring-1', 'ring-foreground/10');
  });

  it('rounds items and marks the destructive variant', async () => {
    await renderOpenMenu();

    const remove = screen.getByRole('menuitem', { name: 'Delete' });
    expect(remove).toHaveClass('rounded-md', 'focus:bg-accent');
    expect(remove).toHaveAttribute('data-variant', 'destructive');
    expect(screen.getByRole('menuitem', { name: 'Profile' })).toHaveAttribute(
      'data-variant',
      'default'
    );
  });

  it('keeps the label unbolded and the separator out of pointer reach', async () => {
    const menu = await renderOpenMenu();

    expect(screen.getByText('Actions')).not.toHaveClass('font-medium');
    expect(
      menu.querySelector('[data-slot="dropdown-menu-separator"]')
    ).toHaveClass('pointer-events-none');
  });

  it('rounds radio items and marks only the chosen one with a check', async () => {
    await renderOpenMenu();

    const chosen = screen.getByRole('menuitemradio', { name: 'By name' });
    expect(chosen).toHaveClass('rounded-md', 'focus:bg-accent');
    expect(chosen.querySelector('.lucide-check')).toBeInTheDocument();
    expect(
      screen
        .getByRole('menuitemradio', { name: 'By date' })
        .querySelector('.lucide-check')
    ).not.toBeInTheDocument();
  });
});
