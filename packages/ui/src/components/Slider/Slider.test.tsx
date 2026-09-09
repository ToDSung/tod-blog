import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import Slider from '@tod-workspace/ui/components/Slider';

const thumbs = () => screen.getAllByRole('slider');

const partOf = (slot: string) =>
  document.querySelector<HTMLElement>(`[data-slot="${slot}"]`);

describe('Slider', () => {
  it('renders one thumb per value of a range', () => {
    render(<Slider aria-label='Price' defaultValue={[25, 75]} />);

    expect(thumbs()).toHaveLength(2);
  });

  it('renders a single thumb when neither value nor defaultValue is given', () => {
    render(<Slider aria-label='Volume' />);

    expect(thumbs()).toHaveLength(1);
  });

  it('raises the value with the arrow keys', async () => {
    render(<Slider aria-label='Volume' defaultValue={[50]} />);

    await userEvent.tab();
    expect(thumbs()[0]).toHaveFocus();

    await userEvent.keyboard('{ArrowRight}');

    expect(thumbs()[0]).toHaveAttribute('aria-valuenow', '51');
  });

  it('renders one thumb per controlled value', () => {
    render(<Slider aria-label='Price' value={[25, 75]} />);

    expect(thumbs()).toHaveLength(2);
  });

  it('names a single thumb with aria-label and leaves the root unnamed', () => {
    render(<Slider aria-label='Volume' defaultValue={[50]} />);

    expect(screen.getByRole('slider', { name: 'Volume' })).toBeInTheDocument();
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(partOf('slider')).not.toHaveAttribute('aria-label');
  });

  it('names a single thumb with aria-labelledby', () => {
    render(
      <>
        <span id='volume-label'>Volume</span>
        <Slider aria-labelledby='volume-label' defaultValue={[50]} />
      </>
    );

    expect(screen.getByRole('slider', { name: 'Volume' })).toBeInTheDocument();
    expect(partOf('slider')).not.toHaveAttribute('aria-labelledby');
  });

  it('names a range as a group and keeps its thumbs apart', () => {
    render(<Slider aria-label='Price' defaultValue={[25, 75]} />);

    const range = within(screen.getByRole('group', { name: 'Price' }));
    expect(range.getByRole('slider', { name: 'Minimum' })).toBeInTheDocument();
    expect(range.getByRole('slider', { name: 'Maximum' })).toBeInTheDocument();
  });

  it('clips a 4px track in both orientations', () => {
    render(<Slider aria-label='Volume' defaultValue={[50]} />);

    expect(partOf('slider-track')).toHaveClass(
      'overflow-hidden',
      'data-horizontal:h-1',
      'data-vertical:w-1'
    );
  });

  it('keeps a white 12px thumb with 2px hover, focus and active rings', () => {
    render(<Slider aria-label='Volume' defaultValue={[50]} />);

    expect(thumbs()[0]).toHaveClass(
      'size-3',
      'bg-white',
      'hover:ring-2',
      'focus-visible:ring-2',
      'active:ring-2'
    );
  });

  it('dims a disabled slider through data-disabled', () => {
    render(<Slider aria-label='Volume' disabled />);

    expect(partOf('slider')).toHaveClass(
      'data-disabled:cursor-not-allowed',
      'data-disabled:opacity-50'
    );
  });

  it('forwards a caller-supplied className alongside the base classes', () => {
    render(
      <Slider
        aria-label='Volume'
        className='custom-class'
        defaultValue={[50]}
      />
    );

    expect(partOf('slider')).toHaveClass('custom-class', 'relative');
  });
});
