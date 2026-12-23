import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import CodeBlock from '@tod-workspace/ui/composed/CodeBlock';

const root = document.documentElement;

const computed = (color: string) => {
  const element = document.createElement('i');
  element.style.color = color;
  document.body.append(element);
  const value = getComputedStyle(element).color;
  element.remove();
  return value;
};

const brightness = (color: string) =>
  color.match(/\d+/g)!.reduce((sum, channel) => sum + Number(channel), 0);

afterEach(() => {
  root.classList.remove('dark');
});

describe('CodeBlock', () => {
  it('colors tokens from the light theme, and from the dark one under .dark', async () => {
    // A synchronous act drops the retry of a component suspended with use().
    await act(async () =>
      render(<CodeBlock code='$gap: 8px;' language='scss' />)
    );
    const token = await screen.findByText('$gap:');
    const light = computed(token.style.getPropertyValue('--shiki-light'));
    const dark = computed(token.style.getPropertyValue('--shiki-dark'));

    expect(brightness(light)).toBeLessThan(brightness(dark));
    expect(getComputedStyle(token).color).toBe(light);

    root.classList.add('dark');
    expect(getComputedStyle(token).color).toBe(dark);
  });

  it('scrolls long code inside the block', () => {
    render(<CodeBlock code={'a'.repeat(200)} style={{ width: 300 }} />);
    const slot = (name: string) =>
      document.querySelector(`[data-slot="${name}"]`)!;

    expect(slot('code-block-content').scrollWidth).toBeGreaterThan(300);
    expect(slot('code-block').scrollWidth).toBe(300);
  });
});
