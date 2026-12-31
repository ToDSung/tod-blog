import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import ToggleGroup, {
  ToggleGroupItem,
} from '@tod-workspace/ui/components/ToggleGroup';

describe('ToggleGroup', () => {
  it('moves the single selection to the option that is clicked', async () => {
    render(
      <ToggleGroup defaultValue='list' type='single'>
        <ToggleGroupItem value='list'>List</ToggleGroupItem>
        <ToggleGroupItem value='grid'>Grid</ToggleGroupItem>
      </ToggleGroup>
    );

    await userEvent.click(screen.getByRole('radio', { name: 'Grid' }));

    expect(screen.getByRole('radio', { name: 'Grid' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'List' })).not.toBeChecked();
  });

  it('uses the default variant at the md size unless told otherwise', () => {
    render(<ToggleGroup aria-label='View' type='single' />);

    const group = screen.getByLabelText('View');
    expect(group).toHaveAttribute('data-variant', 'default');
    expect(group).toHaveAttribute('data-size', 'md');
    expect(group).toHaveClass('bg-muted', 'data-[variant=default]:h-8');
  });

  it('forwards a caller-supplied className alongside the base classes', () => {
    render(
      <ToggleGroup aria-label='View' className='group-class' type='single'>
        <ToggleGroupItem className='item-class' value='list'>
          List
        </ToggleGroupItem>
      </ToggleGroup>
    );

    expect(screen.getByLabelText('View')).toHaveClass(
      'group-class',
      'group/toggle-group'
    );
    expect(screen.getByRole('radio')).toHaveClass(
      'item-class',
      'focus-visible:ring-2'
    );
  });
});
