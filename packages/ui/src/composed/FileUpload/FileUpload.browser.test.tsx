import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';

import type { FileUploadProps } from '@tod-workspace/ui/composed/FileUpload';

import FileUpload from '@tod-workspace/ui/composed/FileUpload';

const root = document.documentElement;

const renderFileUpload = (props?: Partial<FileUploadProps>) => {
  const { container } = render(
    <div style={{ width: 240 }}>
      <FileUpload
        removeLabel='Remove image'
        onFileSelect={() => {}}
        onRemove={() => {}}
        {...props}
      >
        Upload an image
      </FileUpload>
      <p style={{ borderColor: 'var(--ring)' }}>Ring</p>
    </div>
  );
  return container.querySelector<HTMLElement>('[data-slot="file-upload"]')!;
};

const borderOf = (element: Element) => getComputedStyle(element).borderColor;

afterEach(() => {
  root.removeAttribute('data-theme');
  root.classList.remove('dark');
});

describe('FileUpload', () => {
  it.each([
    { theme: 'professional', mode: 'light' },
    { theme: 'professional', mode: 'dark' },
    { theme: 'ocean', mode: 'light' },
    { theme: 'ocean', mode: 'dark' },
  ])(
    'shows keyboard focus on the visible control in $theme $mode',
    async ({ theme, mode }) => {
      root.setAttribute('data-theme', theme);
      root.classList.toggle('dark', mode === 'dark');
      const control = renderFileUpload();
      control.style.transition = 'none';

      await userEvent.tab();

      expect(screen.getByLabelText('Upload an image')).toHaveFocus();
      expect(borderOf(control)).toBe(borderOf(screen.getByText('Ring')));
      expect(getComputedStyle(control).boxShadow).toContain('0px 0px 0px 2px');
    }
  );

  it('covers the visible control with a transparent input, edges included', () => {
    const control = renderFileUpload();
    const { bottom, left, right, top } = control.getBoundingClientRect();
    const middle = (top + bottom) / 2;
    const center = (left + right) / 2;
    const input = screen.getByLabelText('Upload an image');

    expect(getComputedStyle(input).opacity).toBe('0');
    expect(document.elementFromPoint(left + 0.5, middle)).toBe(input);
    expect(document.elementFromPoint(right - 0.5, middle)).toBe(input);
    expect(document.elementFromPoint(center, top + 0.5)).toBe(input);
    expect(document.elementFromPoint(center, bottom - 0.5)).toBe(input);
  });

  it('keeps its size, clips a long file name and leaves room for the remove ring', () => {
    const { height, width } = renderFileUpload().getBoundingClientRect();
    const selected = renderFileUpload({
      fileName: 'annual-team-photo-with-everyone-2026.png',
    }).getBoundingClientRect();
    const name = screen.getByText(/annual-team-photo/);
    const ringAndBorder = 3;
    const remove = screen
      .getByRole('button', { name: 'Remove image' })
      .getBoundingClientRect();

    expect(selected.height).toBe(height);
    expect(selected.width).toBe(width);
    expect(name.scrollWidth).toBeGreaterThan(name.clientWidth);
    expect(getComputedStyle(name).textOverflow).toBe('ellipsis');
    expect(selected.right - remove.right).toBeGreaterThanOrEqual(ringAndBorder);
    expect(remove.top - selected.top).toBeGreaterThanOrEqual(ringAndBorder);
    expect(selected.bottom - remove.bottom).toBeGreaterThanOrEqual(
      ringAndBorder
    );
  });

  it('dims the disabled control once in both states', () => {
    const opacityOf = (element: Element) => getComputedStyle(element).opacity;

    expect(opacityOf(renderFileUpload({ disabled: true }))).toBe('0.5');
    expect(
      opacityOf(renderFileUpload({ disabled: true, fileName: 'photo.png' }))
    ).toBe('0.5');
    expect(
      opacityOf(screen.getByRole('button', { name: 'Remove image' }))
    ).toBe('1');
  });
});
