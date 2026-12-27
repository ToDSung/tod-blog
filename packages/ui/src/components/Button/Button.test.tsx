import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import Button from '@tod-workspace/ui/components/Button';

describe('Button', () => {
  it('defaults to the default variant at md size', () => {
    render(<Button>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('data-variant', 'default');
    expect(button).toHaveAttribute('data-size', 'md');
  });

  it('keeps the 2px rings and lets a caller size its own icon', () => {
    render(<Button>Save</Button>);

    expect(screen.getByRole('button', { name: 'Save' })).toHaveClass(
      'focus-visible:ring-2',
      'aria-invalid:ring-2',
      "[&_svg:not([class*='size-'])]:size-4"
    );

    render(<Button size='sm'>Small</Button>);

    expect(screen.getByRole('button', { name: 'Small' })).toHaveClass(
      "[&_svg:not([class*='size-'])]:size-3.5"
    );
  });

  it('lets a caller className replace a conflicting class', () => {
    render(<Button className='h-12'>Save</Button>);

    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveClass('h-12');
    expect(button).not.toHaveClass('h-8');
  });

  it('applies variant and size and exposes them as data attributes', () => {
    render(
      <Button size='lg' variant='destructive'>
        Delete
      </Button>
    );

    const button = screen.getByRole('button', { name: 'Delete' });
    expect(button).toHaveAttribute('data-variant', 'destructive');
    expect(button).toHaveAttribute('data-size', 'lg');
    expect(button).toHaveClass('text-destructive', 'h-9');
  });

  it('renders the child element instead of a button when asChild is set', () => {
    render(
      <Button asChild>
        <a href='/cv'>Resume</a>
      </Button>
    );

    const link = screen.getByRole('link', { name: 'Resume' });
    expect(link).toHaveAttribute('data-slot', 'button');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
