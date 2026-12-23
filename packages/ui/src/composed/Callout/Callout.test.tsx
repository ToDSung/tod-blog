import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import Callout from '@tod-workspace/ui/composed/Callout';

const slot = (name: string) =>
  screen.getByRole('note').querySelector(`[data-slot="${name}"]`);

describe('Callout', () => {
  it.each([
    ['info', 'bg-info/10', 'text-info'],
    ['tip', 'bg-tip/10', 'text-tip'],
    ['warning', 'bg-warning/10', 'text-warning'],
    ['danger', 'bg-destructive/10', 'text-destructive'],
  ] as const)(
    'renders %s as a note tinted with its colour',
    (variant, background, text) => {
      render(
        <Callout title='Note' variant={variant}>
          Body
        </Callout>
      );

      const callout = screen.getByRole('note');
      expect(callout).toHaveAttribute('data-variant', variant);
      expect(callout).toHaveClass(background, text);
      expect(callout).not.toHaveClass('bg-card');
    }
  );

  it('defaults to info', () => {
    render(<Callout title='Note'>Body</Callout>);

    expect(screen.getByRole('note')).toHaveAttribute('data-variant', 'info');
  });

  it('gives each variant its own decorative icon', () => {
    render(
      <>
        <Callout title='Note' variant='info' />
        <Callout title='Note' variant='tip' />
        <Callout title='Note' variant='warning' />
        <Callout title='Note' variant='danger' />
      </>
    );

    const icons = screen
      .getAllByRole('note')
      .map(callout =>
        callout.querySelector(':scope > svg[aria-hidden="true"]')
      );
    expect(icons).not.toContain(null);
    expect(new Set(icons.map(icon => icon?.innerHTML)).size).toBe(4);
  });

  it('identifies itself as a callout', () => {
    render(<Callout title='Note'>Body</Callout>);

    expect(screen.getByRole('note')).toHaveAttribute('data-slot', 'callout');
  });

  it('shows the title in the variant colour and the body in the foreground colour', () => {
    render(<Callout title='Heads up'>Body</Callout>);

    expect(slot('alert-title')).toHaveTextContent('Heads up');
    expect(slot('alert-title')?.className).not.toMatch(/(^|\s)text-/);
    expect(slot('alert-description')).toHaveTextContent('Body');
    expect(slot('alert-description')).toHaveClass('text-foreground');
    expect(slot('alert-description')).not.toHaveClass('text-muted-foreground');
  });

  it('lets the caller override the role and add a className', () => {
    render(
      <Callout className='callout-class' role='status' title='Note'>
        Body
      </Callout>
    );

    expect(screen.getByRole('status')).toHaveClass(
      'callout-class',
      'bg-info/10'
    );
  });
});
