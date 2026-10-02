import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import Spinner from '@tod-workspace/ui/components/Spinner';

describe('Spinner', () => {
  it('announces itself as a 16px spinning status named Loading', () => {
    render(<Spinner />);

    const spinner = screen.getByRole('status', { name: 'Loading' });
    expect(spinner).toHaveAttribute('data-slot', 'spinner');
    expect(spinner).toHaveClass('size-4', 'animate-spin');
  });

  it('draws the lucide loader glyph', () => {
    render(<Spinner />);

    expect(screen.getByRole('status').querySelector('path')).not.toBeNull();
  });

  it('lets the caller override the name and the role', () => {
    render(<Spinner aria-label='Saving' role='img' />);

    expect(screen.getByRole('img', { name: 'Saving' })).toBeInTheDocument();
  });

  it('keeps spinning when the caller resizes it', () => {
    render(<Spinner className='size-6' />);

    const spinner = screen.getByRole('status');
    expect(spinner).toHaveClass('size-6', 'animate-spin');
    expect(spinner).not.toHaveClass('size-4');
  });
});
