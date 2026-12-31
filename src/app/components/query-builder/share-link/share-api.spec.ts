import fixture from './share-record.fixture.json';
import { loadSharedQuery } from './load-shared-query';
import { createShare, readShare } from './share-api';

const answer = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });

describe('the API of share links (PER-359)', () => {
  const signal = new AbortController().signal;
  const spyOnFetch = () => vi.spyOn(window, 'fetch');
  let fetched: ReturnType<typeof spyOnFetch>;

  // With braces: a function returned from `beforeEach` runs after the test
  beforeEach(() => {
    fetched = spyOnFetch();
  });

  it('sends the record and the fingerprint, with no cookie and no token', async () => {
    fetched.mockResolvedValue(answer(201, { id: 'Fx7kQ2pA', expiresAt: '2026-12-29T14:20:00.000Z' }));

    expect(await createShare('abc', 'f'.repeat(64), signal))
      .toEqual({ status: 'created', id: 'Fx7kQ2pA', expiresAt: new Date('2026-12-29T14:20:00.000Z') });

    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe('https://www.powerexplorer.net/api/share');
    expect(init).toMatchObject({
      method: 'POST', credentials: 'omit', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: 'abc', account: 'f'.repeat(64) })
    });
  });

  it('leaves the account out for a tab without one', async () => {
    fetched.mockResolvedValue(answer(500));

    await createShare('abc', undefined, signal);

    expect(fetched.mock.calls[0][1]!.body).toBe('{"data":"abc"}');
  });

  it('tells a full limit, a record that is too large and every other failure apart', async () => {
    fetched.mockResolvedValueOnce(answer(429, { retryAt: '2026-12-29T00:00:00.000Z' }));
    expect(await createShare('abc', undefined, signal))
      .toEqual({ status: 'limit', retryAt: new Date('2026-12-29T00:00:00.000Z') });

    fetched.mockResolvedValueOnce(answer(429));
    expect(await createShare('abc', undefined, signal)).toEqual({ status: 'limit', retryAt: null });

    fetched.mockResolvedValueOnce(answer(413));
    expect(await createShare('abc', undefined, signal)).toEqual({ status: 'too-large' });

    for (const response of [answer(403), answer(503), answer(201, { id: '../x', expiresAt: 'soon' }), new Response('<html>', { status: 201 })]) {
      fetched.mockResolvedValueOnce(response);
      expect(await createShare('abc', undefined, signal)).toEqual({ status: 'failed' });
    }

    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await createShare('abc', undefined, signal)).toEqual({ status: 'failed' });
  });

  it('reads a record and names why there is none', async () => {
    fetched.mockResolvedValueOnce(answer(200, { data: 'abc' }));
    expect(await readShare('Fx7kQ2pA')).toEqual({ status: 'found', data: 'abc' });
    expect(fetched.mock.calls[0][0]).toBe('https://www.powerexplorer.net/api/share/Fx7kQ2pA');

    for (const [response, status] of [[answer(404), 'gone'], [answer(400), 'incomplete'], [answer(503), 'failed'], [answer(200, { data: 1 }), 'failed']] as const) {
      fetched.mockResolvedValueOnce(response);
      expect(await readShare('Fx7kQ2pA')).toEqual({ status });
    }
  });

  it('opens the query of a link, and words each problem for the user', async () => {
    const link = { id: fixture.id, key: fixture.key };
    fetched.mockResolvedValueOnce(answer(200, { data: fixture.data }));
    expect(await loadSharedQuery(link)).toMatchObject({ query: { xml: fixture.record.xml } });

    fetched.mockResolvedValueOnce(answer(404));
    expect(await loadSharedQuery(link)).toEqual({ problem: 'This link no longer works. A shared query is deleted after one day.' });

    fetched.mockResolvedValueOnce(answer(200, { data: fixture.data }));
    expect(await loadSharedQuery({ ...link, key: 'B'.repeat(22) }))
      .toEqual({ problem: 'This link is not complete. Copy the whole link and open it again.' });

    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await loadSharedQuery(link))
      .toEqual({ problem: 'The shared query did not load. Check your connection and open the link again.' });
  });
});
