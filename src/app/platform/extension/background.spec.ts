describe('the service worker of the extension: share links (PER-359)', () => {
  const SITE = 'https://www.powerexplorer.net';
  const APP = 'chrome-extension://extension-id/index.html';
  const id = 'Fx7kQ2pA';
  const key = 'ABEiM0RVZneImaq7zN3u_w';
  const open = { type: 'open-shared-query', id, key };

  type Listener = (message: unknown, sender: { origin?: string }, respond: (answer: unknown) => void) => boolean;
  let listener: Listener;
  let tabs: { id: number, windowId: number, url?: string, pendingUrl?: string }[];
  let created: number;
  let sent: unknown[];
  /** How the page of the app answers */
  let app: () => Promise<unknown>;

  beforeAll(async () => {
    vi.stubGlobal('chrome', {
      action: { onClicked: { addListener: vi.fn() } },
      runtime: {
        getURL: (page: string) => `chrome-extension://extension-id/${page}`,
        getManifest: () => ({ version: '1.2.3' }),
        onMessageExternal: { addListener: (added: Listener) => { listener = added; } },
        sendMessage: async (message: unknown) => {
          sent.push(message);
          return app();
        }
      },
      tabs: {
        query: async () => tabs,
        create: async () => {
          created++;
          tabs.push({ id: 100, windowId: 1, pendingUrl: APP });
        },
        update: vi.fn()
      },
      windows: { get: async () => ({ state: 'normal' }), update: vi.fn() }
    });
    await import('../../../../extension/background.js');
  });

  afterAll(() => vi.unstubAllGlobals());

  beforeEach(() => {
    tabs = [];
    created = 0;
    sent = [];
    app = async () => ({ ok: true });
  });

  /** What the site gets back, and whether the channel stays open for a later answer */
  function send(message: unknown, origin: string | null = SITE) {
    let answer: unknown;
    let answered!: () => void;
    const done = new Promise<void>(resolve => answered = resolve);
    const later = listener(message, { origin: origin ?? undefined }, value => { answer = value; answered(); });
    return { later, answer: () => answer, done };
  }

  it('tells the site its version', () => {
    expect(send({ type: 'ping' }).answer()).toEqual({ type: 'pong', version: '1.2.3' });
  });

  it('answers no other origin', () => {
    for (const origin of ['https://powerexplorer.net', 'https://www.powerexplorer.net.example.com', 'http://www.powerexplorer.net', null]) {
      for (const message of [{ type: 'ping' }, open]) {
        const reply = send(message, origin);
        expect(reply.later).toBe(false);
        expect(reply.answer()).toBeUndefined();
      }
    }
    expect(created).toBe(0);
    expect(sent).toEqual([]);
  });

  it('takes no message of another shape', () => {
    const messages = [
      null, 'ping', {}, { type: 'other' }, { ...open, id: 'short' }, { ...open, id: `${id}/` }, { ...open, key: `${key}x` },
      { ...open, id: [id] }, { ...open, key: { toString: () => key } }
    ];

    for (const message of messages) {
      expect(send(message).later).toBe(false);
    }
    expect(created).toBe(0);
    expect(sent).toEqual([]);
  });

  it('opens the app, and says ok only once a tab of it has taken the link', async () => {
    let tries = 0;
    app = async () => {
      // The page is still loading
      if (++tries < 3) throw new Error('Could not establish connection');
      return { ok: true };
    };

    const reply = send(open);
    expect(reply.later).toBe(true);
    await reply.done;

    expect(reply.answer()).toEqual({ ok: true });
    expect(created).toBe(1);
    expect(tries).toBe(3);
    expect(sent[0]).toEqual({ type: 'shared-query', tabId: 100, id, key });
  });

  it('uses the tab of the app that is there', async () => {
    tabs = [{ id: 5, windowId: 1, url: APP }];

    const reply = send(open);
    await reply.done;

    expect(reply.answer()).toEqual({ ok: true });
    expect(created).toBe(0);
    expect(sent).toEqual([{ type: 'shared-query', tabId: 5, id, key }]);
  });

  it('gives up before the page of the site does', async () => {
    vi.useFakeTimers();
    app = () => new Promise(vi.fn());

    const reply = send(open);
    await vi.advanceTimersByTimeAsync(13_900);
    expect(reply.answer()).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);

    expect(reply.answer()).toEqual({ ok: false });
    vi.useRealTimers();
  });
});
