import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import Callout from '@tod-workspace/ui/composed/Callout';
import CodeBlock from '@tod-workspace/ui/composed/CodeBlock';

describe('Callout', () => {
  it('spaces the blocks of its body and marks its lists', () => {
    render(
      <Callout title='Note'>
        <p>a</p>
        <p>b</p>
        <ul>
          <li>c</li>
        </ul>
        <ol>
          <li>d</li>
        </ol>
      </Callout>
    );
    const [bulleted, numbered] = screen.getAllByRole('list');
    const blocks = [...bulleted.parentElement!.children].map(block =>
      block.getBoundingClientRect()
    );

    for (const [index, block] of blocks.slice(1).entries()) {
      expect(block.top).toBeGreaterThan(blocks[index].bottom);
    }
    expect(getComputedStyle(bulleted).listStyleType).toBe('disc');
    expect(getComputedStyle(numbered).listStyleType).toBe('decimal');
  });

  it('gives inline code a background and leaves code blocks alone', () => {
    render(
      <Callout title='Note'>
        <code>direct</code>
        <p>
          <code>nested</code>
        </p>
        <CodeBlock code='block' />
      </Callout>
    );
    const background = (text: string) =>
      getComputedStyle(screen.getByText(text, { selector: 'code' }))
        .backgroundColor;

    expect(background('direct')).not.toBe('rgba(0, 0, 0, 0)');
    expect(background('nested')).toBe(background('direct'));
    expect(background('block')).toBe('rgba(0, 0, 0, 0)');
  });
});
