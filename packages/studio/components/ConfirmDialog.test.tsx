import { screen } from '@testing-library/react';
import { expect, it } from 'vitest';

import { button, elapse, renderStudio } from '@/test/renderStudio';

it.each(['{Escape}', '{Enter}'])(
  'returns the focus to the button that opened it after %s',
  async key => {
    const user = renderStudio('/?batch=coast-dawn&step=settings');

    button('重新產生整批').focus();
    await user.keyboard('{Enter}');
    expect(button('返回')).toHaveFocus();
    await user.keyboard(key);
    await elapse(0);

    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(button('重新產生整批')).toHaveFocus();
  }
);
