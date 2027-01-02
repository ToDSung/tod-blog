import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from '@/app/api/[...path]/route.dev';

const SERVER = 'http://127.0.0.1:4600';

const passedOn = vi.fn<typeof fetch>();

const createRequest = (method: string, headers: Record<string, string>) =>
  new Request('http://127.0.0.1:4601/api/batches?name=a%2Fb', {
    headers,
    method,
  });

beforeEach(() => {
  vi.stubEnv('PORT', '4601');
  vi.stubGlobal('fetch', passedOn);
  passedOn.mockReset().mockImplementation(async () => new Response('{}'));
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each([
  ['GET', GET],
  ['POST', POST],
])('%s through the development server', (method, handler) => {
  it.each(['example.com', 'example.com:4601', '127.0.0.1:4600'])(
    'is refused for the host %s',
    async host => {
      const origin = 'http://127.0.0.1:4601';
      const response = await handler(createRequest(method, { host, origin }));

      expect(response.status).toBe(403);
      expect(passedOn).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['http://127.0.0.1:4601', SERVER],
    ['http://localhost:4601', SERVER],
    ['http://example.com', 'http://example.com'],
    ['http://127.0.0.1:4600', 'http://127.0.0.1:4600'],
    ['null', 'null'],
    [null, null],
  ])('with the origin %s has the origin %s', async (origin, expected) => {
    const headers = { host: 'localhost:4601', ...(origin && { origin }) };
    const response = await handler(createRequest(method, headers));

    expect(response.status).toBe(200);
    const [url, init] = passedOn.mock.calls[0];
    expect(url).toBe(`${SERVER}/api/batches?name=a%2Fb`);
    expect(init?.method).toBe(method);
    expect(new Headers(init?.headers).get('origin')).toBe(expected);
  });
});

it('says that the server cannot be reached', async () => {
  passedOn.mockRejectedValue(new TypeError('fetch failed'));

  const response = await GET(createRequest('GET', { host: '127.0.0.1:4601' }));

  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({
    message: '無法連線到 Studio server。',
  });
});
