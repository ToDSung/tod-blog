import { render, screen } from '@testing-library/react';
import { HomeIcon } from 'lucide-react';
import { describe, expect, it } from 'vitest';

import Command, {
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@tod-workspace/ui/components/Command';

const leftOf = (element: Element | null) =>
  element!.getBoundingClientRect().left;

describe('Command', () => {
  it('lines the search icon up with the row icons', () => {
    render(
      <Command label='Command menu'>
        <CommandInput />
        <CommandList>
          <CommandGroup>
            <CommandItem>
              <HomeIcon />
              Home
            </CommandItem>
          </CommandGroup>
        </CommandList>
      </Command>
    );

    const searchIcon = document.querySelector(
      '[data-slot="input-group-addon"] svg'
    );
    const rowIcon = screen.getByRole('option').querySelector('svg');

    expect(Math.abs(leftOf(searchIcon) - leftOf(rowIcon))).toBeLessThanOrEqual(
      1
    );
  });

  it('draws no focus ring around the search field', () => {
    render(
      <Command label='Command menu'>
        <CommandInput />
      </Command>
    );
    const field = screen.getByRole('combobox');
    const group = field.closest<HTMLElement>('[data-slot="input-group"]')!;
    const { borderColor, boxShadow } = getComputedStyle(group);

    field.focus();

    expect(field).toHaveFocus();
    expect(getComputedStyle(group).boxShadow).toBe(boxShadow);
    expect(getComputedStyle(group).borderColor).toBe(borderColor);
  });
});
