export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await request.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  } catch {
    throw new HttpError(400, 'Body must be JSON');
  }
}

// Every response is user-specific, and some carry key material.
const NO_STORE = { 'Cache-Control': 'no-store' };

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: NO_STORE });
}

export function withErrors(handler: (request: Request) => Promise<unknown>) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    try {
      return json(await handler(request));
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      const status = (error as { status?: unknown }).status;
      if (typeof status === 'number' && status >= 400 && status < 500 && error instanceof Error) {
        // Upstream client errors (e.g. Privy configuration) are safe and useful to surface.
        return json({ error: error.message }, 502);
      }
      return json({ error: 'Internal error' }, 500);
    }
  };
}
