import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import Stepper, { StepperItem } from '@tod-workspace/ui/composed/Stepper';

const step = (name: string) => screen.getByRole('button', { name });

describe('Stepper', () => {
  it('lists the steps inside a navigation landmark', () => {
    render(
      <Stepper aria-label='Checkout'>
        <StepperItem>Cart</StepperItem>
        <StepperItem>Review</StepperItem>
      </Stepper>
    );

    const nav = screen.getByRole('navigation', { name: 'Checkout' });
    const list = within(nav).getByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(list.tagName).toBe('OL');
    expect(items).toHaveLength(2);
    expect(items[1]).toContainElement(step('Review'));
  });

  it('marks only the current step', () => {
    render(
      <Stepper aria-label='Checkout'>
        <StepperItem>Cart</StepperItem>
        <StepperItem current>Shipping</StepperItem>
      </Stepper>
    );

    expect(step('Shipping')).toHaveAttribute('aria-current', 'step');
    expect(step('Cart')).not.toHaveAttribute('aria-current');
  });

  it('fills the current step and its number', () => {
    render(
      <Stepper aria-label='Checkout'>
        <StepperItem>Cart</StepperItem>
        <StepperItem current>Shipping</StepperItem>
      </Stepper>
    );
    const numberOf = (name: string) =>
      step(name).querySelector('[data-slot="stepper-item-number"]');

    expect(step('Shipping')).toHaveClass('bg-muted');
    expect(numberOf('Shipping')).toHaveClass(
      'bg-primary',
      'text-primary-foreground'
    );
    expect(step('Cart')).not.toHaveClass('bg-muted');
    expect(step('Cart')).toHaveClass('hover:text-foreground');
    expect(numberOf('Cart')).toHaveClass('bg-muted');
  });

  it('forwards button props and does not submit a surrounding form', async () => {
    const onClick = vi.fn();
    const onSubmit = vi.fn();
    render(
      <form onSubmit={onSubmit}>
        <Stepper aria-label='Checkout'>
          <StepperItem onClick={onClick}>Cart</StepperItem>
          <StepperItem disabled>Review</StepperItem>
        </Stepper>
      </form>
    );

    await userEvent.click(step('Cart'));

    expect(onClick).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(step('Review')).toBeDisabled();
  });

  it('forwards a caller-supplied className alongside the base classes', () => {
    render(
      <Stepper aria-label='Checkout' className='nav-class'>
        <StepperItem className='item-class'>Cart</StepperItem>
      </Stepper>
    );

    expect(screen.getByRole('navigation')).toHaveClass('nav-class', 'w-full');
    expect(step('Cart')).toHaveClass(
      'item-class',
      'h-8',
      'rounded-lg',
      'focus-visible:border-ring',
      'focus-visible:ring-2'
    );
  });
});
