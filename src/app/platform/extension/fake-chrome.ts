import { ChromeApi, ChromeMessageListener, ChromeMessageSender, ChromeStorageArea, ChromeTab } from './chrome-api';
import { PageLocks } from './page-locks';

/** In-memory `chrome.*` for specs */
export class FakeChrome implements ChromeApi {
  static readonly SIGN_IN_TAB = 7;
  static readonly ID = 'extension-id';
  /** The tab of the page under test */
  static readonly OWN_TAB = 42;

  readonly sessionData: { [key: string]: any } = {};
  readonly localData: { [key: string]: any } = {};
  readonly createdWindows: string[] = [];
  readonly removedTabs: number[] = [];
  /** Called with the address of every window the code opens, and the id of its tab */
  onWindowOpened: (url: string, tabId: number) => void = () => { };

  private readonly updatedListeners = new Set<(tabId: number, changeInfo: { url?: string }, tab: ChromeTab) => void>();
  private readonly removedListeners = new Set<(tabId: number) => void>();

  private readonly messageListeners = new Set<ChromeMessageListener>();

  readonly runtime = {
    id: FakeChrome.ID,
    onMessage: {
      addListener: (listener: ChromeMessageListener) => { this.messageListeners.add(listener); },
      removeListener: (listener: ChromeMessageListener) => { this.messageListeners.delete(listener); }
    }
  };

  /** A message from another part of the extension. Returns what the page answered */
  message(message: unknown, sender: ChromeMessageSender = { id: FakeChrome.ID }): unknown[] {
    const answers: unknown[] = [];
    this.messageListeners.forEach(listener => listener(message, sender, answer => answers.push(answer)));
    return answers;
  }

  get messageListenerCount(): number {
    return this.messageListeners.size;
  }

  readonly storage = { session: area(this.sessionData), local: area(this.localData) };

  readonly windows = {
    create: async ({ url }: { url: string }) => {
      // The first window has SIGN_IN_TAB, the ones after it the ids after that
      const tabId = FakeChrome.SIGN_IN_TAB + this.createdWindows.push(url) - 1;
      // after the code had the chance to start listening, as a real page load would
      setTimeout(() => this.onWindowOpened(url, tabId));
      return { id: 1, tabs: [{ id: tabId }] };
    }
  };

  readonly tabs = {
    create: async () => ({ id: 100, windowId: 2 }),
    get: async (tabId: number) => ({ id: tabId }),
    getCurrent: async () => ({ id: FakeChrome.OWN_TAB }),
    remove: async (tabId: number) => { this.removedTabs.push(tabId); },
    onUpdated: {
      addListener: listener => { this.updatedListeners.add(listener); },
      removeListener: listener => { this.updatedListeners.delete(listener); }
    },
    onRemoved: {
      addListener: listener => { this.removedListeners.add(listener); },
      removeListener: listener => { this.removedListeners.delete(listener); }
    }
  };

  get listenerCount(): number {
    return this.updatedListeners.size + this.removedListeners.size;
  }

  navigate(tabId: number, url: string): void {
    this.updatedListeners.forEach(listener => listener(tabId, { url }, { id: tabId, url }));
  }

  closeTab(tabId: number): void {
    this.removedListeners.forEach(listener => listener(tabId));
  }
}

/** In-memory Web Locks for specs. `held` stands for the locks of all pages of the extension */
export function fakeLocks(held = new Set<string>()): PageLocks {
  return {
    request: async (name: string, ...rest: unknown[]) => {
      held.add(name);
      return (rest[rest.length - 1] as (lock: null) => unknown)(null);
    },
    query: async () => ({ held: [...held].map(name => ({ name })) })
  } as PageLocks;
}

// Values are copied, as the real storage serializes them
function area(data: { [key: string]: any }): ChromeStorageArea {
  const copy = value => JSON.parse(JSON.stringify(value));
  return {
    get: async key => key === null ? copy(data) : key in data ? { [key]: copy(data[key]) } : {},
    set: async items => { Object.assign(data, copy(items)); },
    remove: async key => { delete data[key]; }
  };
}
