import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { NumberFieldProps } from '@/components/NumberField';
import type { ReactNode } from 'react';

import NumberField from '@/components/NumberField';
import StudioProvider from '@/state/StudioProvider';
import { createFakeClient } from '@/test/fake/client';

const report = vi.fn();

const Example = (props: Partial<NumberFieldProps>) => {
  const [value, setValue] = useState(5);
  return (
    <>
      <NumberField
        label='數字'
        max={20}
        min={2}
        value={value}
        onValueChange={next => {
          report(next);
          setValue(next);
        }}
        {...props}
      />
      <button type='button' onClick={() => setValue(7)}>
        改成 7
      </button>
    </>
  );
};

const Studio = ({ children }: { children: ReactNode }) => (
  <StudioProvider createClient={createFakeClient}>{children}</StudioProvider>
);

const input = () => screen.getByRole('spinbutton');

describe('NumberField', () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

  beforeEach(() => {
    report.mockClear();
  });

  it('keeps an invalid text with the reason once it loses focus, until it is corrected', async () => {
    render(<Example />, { wrapper: Studio });
    const reason = '數字要是 2 到 20 之間的整數。';

    await user.clear(input());
    await user.type(input(), '1');
    expect(screen.queryByText(reason)).toBeNull();
    await user.tab();

    expect(input()).toHaveValue(1);
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(input()).toHaveAccessibleDescription(reason);
    expect(report).not.toHaveBeenCalled();

    await user.type(input(), '2');
    expect(report.mock.calls).toEqual([[12]]);
    expect(input()).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByText(reason)).toBeNull();
  });

  it.each<[string, Partial<NumberFieldProps>, string | null]>([
    ['', {}, '數字要是 2 到 20 之間的整數。'],
    ['21', {}, '數字要是 2 到 20 之間的整數。'],
    ['2.5', {}, '數字要是 2 到 20 之間的整數。'],
    ['2.7', { step: 0.5 }, null],
    ['21', { label: 'CFG', step: 0.5 }, 'CFG 要是 2 到 20 之間的數字。'],
    [
      '264',
      { max: 2048, min: 256, step: 16 },
      '數字要是 256 到 2048 之間，而且是 16 的倍數。',
    ],
    ['272', { max: 2048, min: 256, step: 16 }, null],
    ['0', { max: undefined, min: 1 }, '數字要是 1 以上的整數。'],
    ['', { max: undefined, min: undefined, step: 0.05 }, '數字要是數字。'],
  ])('judges "%s" with %o', async (text, props, reason) => {
    render(<Example {...props} />, { wrapper: Studio });

    await user.clear(input());
    if (text) await user.type(input(), text);
    await user.tab();

    if (reason) expect(input()).toHaveAccessibleDescription(reason);
    else {
      expect(input()).toHaveAttribute('aria-invalid', 'false');
      expect(report).toHaveBeenLastCalledWith(Number(text));
    }
  });

  it('announces the reason in a region that was there before', async () => {
    const { container } = render(<Example />, { wrapper: Studio });
    const region = container.querySelector('[aria-live="polite"]');
    expect(region).toBeEmptyDOMElement();

    await user.clear(input());
    await user.tab();

    expect(region).toHaveTextContent('數字要是 2 到 20 之間的整數。');
  });

  it('follows a value that something else changed', async () => {
    render(<Example />, { wrapper: Studio });
    await user.clear(input());

    await user.click(screen.getByRole('button'));

    expect(input()).toHaveValue(7);
    expect(input()).toHaveAttribute('aria-invalid', 'false');
  });

  it('forgets an unfinished text when it is disabled', async () => {
    const { rerender } = render(<Example />, { wrapper: Studio });
    await user.clear(input());

    rerender(<Example disabled />);
    expect(input()).toHaveValue(5);
    rerender(<Example />);
    expect(input()).toHaveValue(5);
  });
});
