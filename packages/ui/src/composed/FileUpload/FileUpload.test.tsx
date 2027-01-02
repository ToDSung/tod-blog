import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { FileUploadProps } from '@tod-workspace/ui/composed/FileUpload';

import Field, { FieldLabel } from '@tod-workspace/ui/components/Field';
import FileUpload from '@tod-workspace/ui/composed/FileUpload';

const png = new File(['x'], 'photo.PNG', { type: 'image/png' });

const Harness = (props: Partial<FileUploadProps>) => {
  const [fileName, setFileName] = useState<string>();

  return (
    <FileUpload
      fileName={fileName}
      removeLabel='Remove image'
      {...props}
      onFileSelect={file => {
        props.onFileSelect?.(file);
        setFileName(file.name);
      }}
      onRemove={() => setFileName(undefined)}
    >
      Upload an image
    </FileUpload>
  );
};

const input = () => screen.getByLabelText<HTMLInputElement>(/Upload an image/);
// userEvent.upload blurs the input before its change event; a browser does not.
const choose = (file: File) =>
  fireEvent.change(input(), { target: { files: [file] } });
const removeButton = () => screen.getByRole('button', { name: 'Remove image' });

describe('FileUpload', () => {
  it('names the input with the prompt and forwards input props to it', () => {
    render(<Harness accept='image/png' aria-describedby='hint' disabled />);

    expect(input()).toHaveAttribute('type', 'file');
    expect(input()).toHaveAttribute('accept', 'image/png');
    expect(input()).toHaveAttribute('aria-describedby', 'hint');
    expect(input()).toBeDisabled();
  });

  it('puts className on the visible control in both states', async () => {
    const { container } = render(<Harness className='max-w-xs' />);
    const control = () => container.querySelector('[data-slot="file-upload"]');

    expect(control()).toHaveClass('max-w-xs');
    await userEvent.upload(input(), png);
    expect(control()).toHaveClass('max-w-xs');
  });

  it('is labelled by a FieldLabel through its id', () => {
    render(
      <Field>
        <FieldLabel htmlFor='photo'>Photo</FieldLabel>
        <Harness id='photo' />
      </Field>
    );

    expect(screen.getByLabelText(/Photo/)).toBe(input());
  });

  it('hands over the chosen file, then shows its name instead of the input', async () => {
    const onFileSelect = vi.fn();
    render(
      <>
        <p id='hint'>Shown on your profile.</p>
        <Harness aria-describedby='hint' onFileSelect={onFileSelect} />
      </>
    );

    await userEvent.upload(input(), png);

    expect(onFileSelect).toHaveBeenCalledExactlyOnceWith(png);
    expect(screen.getByText('photo.PNG')).toBeInTheDocument();
    expect(removeButton()).toHaveAccessibleDescription(
      'Shown on your profile. photo.PNG'
    );
    expect(screen.queryByLabelText(/Upload an image/)).not.toBeInTheDocument();
  });

  it('clears the input so the same file can be chosen again', async () => {
    render(
      <FileUpload
        removeLabel='Remove image'
        onFileSelect={() => {}}
        onRemove={() => {}}
      >
        Upload an image
      </FileUpload>
    );

    await userEvent.upload(input(), png);

    expect(input().files).toHaveLength(0);
  });

  it.each([
    { accept: 'image/jpeg, image/png', matches: true },
    { accept: 'image/*', matches: true },
    { accept: '.PNG', matches: true },
    { accept: undefined, matches: true },
    { accept: 'image/jpeg', matches: false },
    { accept: 'video/*', matches: false },
    { accept: '.jpg', matches: false },
  ])(
    'takes a dropped PNG with accept $accept: $matches',
    async ({ accept, matches }) => {
      const onFileSelect = vi.fn();
      render(<Harness accept={accept} onFileSelect={onFileSelect} />);

      await userEvent.upload(input(), png, { applyAccept: false });

      expect(onFileSelect).toHaveBeenCalledTimes(matches ? 1 : 0);
    }
  );

  it('moves focus to the remove button and back to the input', async () => {
    render(<Harness />);
    act(() => input().focus());

    choose(png);
    expect(removeButton()).toHaveFocus();

    await userEvent.click(removeButton());
    expect(input()).toHaveFocus();
  });

  it('leaves focus alone when a file is dropped on an unfocused input', () => {
    render(<Harness />);

    choose(png);

    expect(removeButton()).not.toHaveFocus();
  });

  it('does not take focus from another control when the name arrives late', () => {
    const props = {
      children: 'Upload an image',
      removeLabel: 'Remove image',
      onFileSelect: () => {},
      onRemove: () => {},
    };
    const { rerender } = render(<FileUpload {...props} />);
    render(<button>Next</button>);
    act(() => input().focus());
    choose(png);

    act(() => screen.getByRole('button', { name: 'Next' }).focus());
    rerender(<FileUpload {...props} fileName='photo.PNG' />);

    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  });

  it('disables the remove button and never submits a form with it', () => {
    render(<Harness disabled fileName='photo.PNG' />);

    expect(removeButton()).toBeDisabled();
    expect(removeButton()).toHaveAttribute('type', 'button');
  });
});
