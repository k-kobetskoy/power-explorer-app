import { SHARE_ID, SHARE_SITE } from '../../../../../shared/share-link';

// The API of the site. It gets an encrypted record and never the key. No token and no cookie goes with a request.

const TIMEOUT_MS = 15_000;

export type CreateResult =
  | { status: 'created', id: string, expiresAt: Date }
  /** A limit of the day is full. `retryAt` is when new links can be made again */
  | { status: 'limit', retryAt: Date | null }
  | { status: 'too-large' }
  | { status: 'failed' };

export type ReadResult =
  | { status: 'found', data: string }
  | { status: 'gone' }
  | { status: 'incomplete' }
  | { status: 'failed' };

/** `account` is left out for a tab without an account */
export function createShare(data: string, account: string | undefined, signal: AbortSignal): Promise<CreateResult> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data, account })
  };

  return request<CreateResult>('', init, signal, async response => {
    if (response.status === 201) {
      const { id, expiresAt } = await response.json();
      const expires = date(expiresAt);
      return typeof id === 'string' && SHARE_ID.test(id) && expires
        ? { status: 'created', id, expiresAt: expires }
        : { status: 'failed' };
    }
    if (response.status === 429) {
      const body = await response.json().catch(() => null);
      return { status: 'limit', retryAt: date(body?.retryAt) };
    }
    return { status: response.status === 413 ? 'too-large' : 'failed' };
  });
}

export function readShare(id: string): Promise<ReadResult> {
  return request<ReadResult>(`/${id}`, {}, undefined, async response => {
    if (response.status === 404) return { status: 'gone' };
    if (response.status === 400) return { status: 'incomplete' };
    if (!response.ok) return { status: 'failed' };

    const { data } = await response.json();
    return typeof data === 'string' ? { status: 'found', data } : { status: 'failed' };
  });
}

/** `failed` for no network, no answer in time and an answer that cannot be read */
async function request<T>(path: string, init: RequestInit, signal: AbortSignal | undefined,
  read: (response: Response) => Promise<T>): Promise<T | { status: 'failed' }> {
  try {
    const response = await fetch(`${SHARE_SITE}/api/share${path}`,
      { ...init, credentials: 'omit', cache: 'no-store', signal: withTimeout(signal) });
    return await read(response);
  } catch {
    // Not logged: the address holds the number of the link
    return { status: 'failed' };
  }
}

// AbortSignal.any needs a newer browser than the manifest of the extension asks for
function withTimeout(signal: AbortSignal | undefined): AbortSignal {
  const controller = new AbortController();
  for (const source of [signal, AbortSignal.timeout(TIMEOUT_MS)]) {
    if (source?.aborted) controller.abort();
    source?.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

function date(value: unknown): Date | null {
  const parsed = typeof value === 'string' ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}
