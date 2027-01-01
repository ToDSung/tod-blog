import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import NumberField from '@/components/NumberField';

const report = vi.fn();

const Example = ({ min = 2, step }: { min?: number; step?: number }) => {
  const [value, setValue] = useState(5);
  return (
    <NumberField
      aria-label='數字'
      max={20}
      min={min}
      step={step}
      value={value}
      onValueChange={next => {
        report(next);
        setValue(next);
      }}
    />
  );
};

const input = () => screen.getByRole('spinbutton');

describe('NumberField', () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

  beforeEach(() => {
    report.mockClear();
  });

  it('stays empty until it loses focus, then shows the last valid value', async () => {
    render(<Example min={0} />);

    await user.clear(input());
    expect(input()).toHaveValue(null);
    expect(report).not.toHaveBeenCalled();

    await user.tab();
    expect(input()).toHaveValue(5);
  });

  it.each([
    ['below the minimum', undefined, '1', []],
    ['above the maximum', undefined, '21', [2]],
    ['a fraction of a whole step', undefined, '2.5', [2]],
    ['a fraction of a fractional step', 0.5, '2.5', [2, 2.5]],
  ])('reports valid values only: %s', async (_, step, text, reported) => {
    render(<Example step={step} />);

    await user.clear(input());
    await user.type(input(), text);

    expect(input()).toHaveValue(Number(text));
    expect(report.mock.calls.flat()).toEqual(reported);
    await user.tab();
    expect(input()).toHaveValue(reported.at(-1) ?? 5);
  });

  it('forgets an unfinished text when it is disabled', async () => {
    const field = (disabled: boolean) => (
      <NumberField disabled={disabled} value={5} onValueChange={report} />
    );
    const { rerender } = render(field(false));
    await user.clear(input());

    rerender(field(true));
    expect(input()).toHaveValue(5);
    rerender(field(false));
    expect(input()).toHaveValue(5);
  });
});
