import { act } from '@testing-library/react';
import { vi } from 'vitest';

import { loadedSnapshot } from '@/test/clients';
import { createFakeClient } from '@/test/fake/client';

interface Answer {
  body?: unknown;
  revision?: number;
  status?: number;
}

/** The first message of a connection, as `API.md` describes it. */
export const fullMessage = (revision: number) => ({
  ...loadedSnapshot(createFakeClient()),
  connection: undefined,
  progress: null,
  revision,
});

/** Takes the place of `fetch` and `EventSource`. The test decides every answer. */
export const startServer = () => {
  const sources: FakeEventSource[] = [];
  const requests: {
    answer: (answer: Answer | string) => Promise<void>;
    body: BodyInit | null | undefined;
    contentType: string | null;
    fail: () => Promise<void>;
    line: string;
  }[] = [];

  class FakeEventSource {
    static readonly CLOSED = 2;
    onerror = () => {};
    onmessage: (event: { data: string }) => void = () => {};
    readyState = 1;
    readonly url: string;

    constructor(url: string) {
      this.url = url;
      sources.push(this);
    }
  }

  const fetchFromTest = (url: string, init: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      requests.push({
        answer: answer =>
          act(async () => {
            if (typeof answer === 'string') {
              resolve(new Response(answer, { status: 502 }));
              return;
            }
            const { body, revision, status = body ? 200 : 204 } = answer;
            resolve(
              new Response(body ? JSON.stringify(body) : null, {
                headers: revision ? { 'studio-revision': `${revision}` } : {},
                status,
              })
            );
          }),
        body: init.body,
        contentType: new Headers(init.headers).get('Content-Type'),
        fail: () => act(async () => reject(new TypeError('Failed to fetch'))),
        line: `${init.method} ${url}`,
      });
    });

  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('fetch', fetchFromTest);

  return {
    requests,
    sources,
    /** The browser connects again by itself, unless it closed the source. */
    disconnect: ({ closed = false } = {}) =>
      act(async () => {
        const source = sources.at(-1)!;
        source.readyState = closed ? FakeEventSource.CLOSED : 0;
        source.onerror();
      }),
    send: (message: object) =>
      act(async () => {
        sources.at(-1)!.onmessage({ data: JSON.stringify(message) });
      }),
  };
};
