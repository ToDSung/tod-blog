import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createConnectionClient, loadedSnapshot } from '@/test/clients';
import { elapse, renderStudio } from '@/test/renderStudio';

const NOTICE = /和 Studio server 的連線中斷/;

describe('the connection', () => {
  it('shows that it is loading instead of an empty list', async () => {
    const { client, setConnection } = createConnectionClient('connecting');
    renderStudio('/?batch=coast-dawn', client);

    expect(screen.getByRole('status')).toHaveTextContent(
      '正在連線到 Studio server…'
    );
    expect(screen.queryByText(/還沒有批次/)).toBeNull();
    expect(window.location.search).toBe('?batch=coast-dawn');

    await setConnection('connected');
    expect(screen.getByRole('main')).toBeVisible();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it.each(['/', '/loras'])('says on %s that it is lost', async url => {
    const { client, setConnection } = createConnectionClient('connected');
    renderStudio(url, client);

    await setConnection('lost');

    expect(screen.getByText(NOTICE)).toBeVisible();
    expect(screen.getByRole('main')).toBeVisible();
  });

  it('keeps unsaved edits while it is lost, and saves them afterwards', async () => {
    const { client, setConnection } = createConnectionClient('connected');
    const user = renderStudio('/?batch=lake-valley', client);
    const width = () => screen.getByRole('spinbutton', { name: '寬' });

    await setConnection('lost');
    await user.tripleClick(width());
    await user.keyboard('640');
    await elapse(1000);
    expect(screen.getByText('沒有儲存：連線中斷')).toBeVisible();
    expect(width()).toHaveValue(640);

    await setConnection('connected');
    expect(screen.getByText('已儲存')).toBeVisible();
    expect(loadedSnapshot(client).batches[0].settings.width).toBe(640);
  });
});
