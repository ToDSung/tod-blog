'use client';

import { Command as CommandPrimitive } from 'cmdk';
import { cn } from 'cn';
import { SearchIcon } from 'lucide-react';

import type { ComponentProps } from 'react';

import InputGroup, {
  InputGroupAddon,
} from '@tod-workspace/ui/components/InputGroup';

export interface CommandInputProps extends ComponentProps<
  typeof CommandPrimitive.Input
> {}

const CommandInput = ({ className, ...props }: CommandInputProps) => {
  return (
    <div className='p-1 pb-0' data-slot='command-input-wrapper'>
      <InputGroup className='border-input/30 bg-input/30'>
        <CommandPrimitive.Input
          className={cn(
            'w-full px-2.5 text-base outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm',
            className
          )}
          data-slot='command-input'
          {...props}
        />
        <InputGroupAddon className='pl-1.5'>
          <SearchIcon />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
};

export default CommandInput;
