'use client';

import { FieldError } from '@tod-workspace/ui/components/Field';
import Input from '@tod-workspace/ui/components/Input';
import { toast } from '@tod-workspace/ui/components/Toaster';
import { useEffect, useId, useRef, useState } from 'react';

import type { LoraMenu } from '@/api/types';

import { useMenus } from '@/state/useMenus';

export interface MenuNameProps {
  menu: LoraMenu;
  /** Whether the menu is new, so that its name is ready to be typed over. */
  naming: boolean;
  readOnly: boolean;
}

const MenuName = ({ menu, naming, readOnly }: MenuNameProps) => {
  const { rename } = useMenus();
  const inputRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(false);
  const errorId = useId();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!naming) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [naming]);

  const reset = () => {
    setText(null);
    setError(null);
  };

  const commit = () => {
    if (text === null || saving) return;
    const name = text.trim();
    if (!name) {
      setError(`名稱不能是空白，選單仍叫「${menu.name}」。`);
      return;
    }
    if (name === menu.name) {
      reset();
      return;
    }
    setSaving(true);
    rename(menu.id, name)
      .then(reset, (failure: Error) => {
        const reason = `沒有改名，選單仍叫「${menu.name}」：${failure.message}`;
        if (mounted.current) setError(reason);
        else toast.error(reason);
      })
      .finally(() => setSaving(false));
  };

  return (
    <div className='flex max-w-96 min-w-0 flex-1 flex-col gap-1'>
      <Input
        ref={inputRef}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={error !== null}
        aria-label='選單名稱'
        className='font-medium'
        readOnly={saving || readOnly}
        value={text ?? menu.name}
        onBlur={commit}
        onChange={event => {
          setText(event.target.value);
          setError(null);
        }}
        onKeyDown={event => {
          // Enter also ends the composition of a Chinese word.
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') commit();
          if (event.key === 'Escape') reset();
        }}
      />
      <FieldError id={errorId}>{error}</FieldError>
    </div>
  );
};

export default MenuName;
