import { UNREACHABLE } from '@/api/httpClient';

const SERVER = 'http://127.0.0.1:4600';

/** Passes `/api` on to the server while `next dev` runs. */
const passOn = async (request: Request) => {
  const { PORT } = process.env;
  const ownHosts = [`127.0.0.1:${PORT}`, `localhost:${PORT}`];
  // The server cannot see this address, so its check for other websites is repeated here.
  if (!ownHosts.includes(request.headers.get('host') ?? '')) {
    return new Response(null, { status: 403 });
  }

  const headers = new Headers();
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const origin = request.headers.get('origin');
  if (origin) {
    const isOwn = ownHosts.some(host => origin === `http://${host}`);
    headers.set('origin', isOwn ? SERVER : origin);
  }

  const { pathname, search } = new URL(request.url);
  const body = request.body && (await request.arrayBuffer());
  try {
    const response = await fetch(`${SERVER}${pathname}${search}`, {
      body,
      headers,
      method: request.method,
      signal: request.signal,
    });
    return new Response(response.body, response);
  } catch {
    return Response.json({ message: UNREACHABLE }, { status: 502 });
  }
};

export const DELETE = passOn;
export const GET = passOn;
export const POST = passOn;
export const PUT = passOn;
