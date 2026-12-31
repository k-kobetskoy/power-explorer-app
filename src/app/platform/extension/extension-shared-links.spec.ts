import { TestBed } from '@angular/core/testing';
import { SharedLink } from '../../../../shared/share-link';
import { SharedLinks } from '../shared-links';
import { CHROME_API, ChromeMessageSender } from './chrome-api';
import { ExtensionSharedLinks } from './extension-shared-links';
import { FakeChrome } from './fake-chrome';

describe('ExtensionSharedLinks (PER-359)', () => {
  const id = 'Fx7kQ2pA';
  const key = 'ABEiM0RVZneImaq7zN3u_w';
  const message = { type: 'shared-query', tabId: FakeChrome.OWN_TAB, id, key };

  let chrome: FakeChrome;
  let received: SharedLink[];
  let stop: () => void;

  beforeEach(async () => {
    chrome = new FakeChrome();
    received = [];
    TestBed.configureTestingModule({
      providers: [{ provide: CHROME_API, useValue: chrome }, { provide: SharedLinks, useClass: ExtensionSharedLinks }]
    });
    const subscription = TestBed.inject(SharedLinks).links$.subscribe(link => received.push(link));
    stop = () => subscription.unsubscribe();
    // The page reads its own tab first
    await vi.waitFor(() => expect(chrome.messageListenerCount).toBe(1));
  });

  afterEach(() => stop());

  it('takes a link the service worker sends to this tab, and says so', () => {
    expect(chrome.message(message)).toEqual([{ ok: true }]);
    expect(received).toEqual([{ id, key }]);
  });

  it('leaves a link for another tab to that tab', () => {
    expect(chrome.message({ ...message, tabId: FakeChrome.OWN_TAB + 1 })).toEqual([]);
    expect(received).toEqual([]);
  });

  it('takes nothing from another extension or from a page, and nothing of another shape', () => {
    const senders: ChromeMessageSender[] = [{ id: 'another-extension' }, {}, { id: FakeChrome.ID, tab: { id: 3 } }];
    for (const sender of senders) {
      expect(chrome.message(message, sender)).toEqual([]);
    }
    for (const other of [null, 'text', {}, { ...message, type: 'other' }, { ...message, id: 'short' }, { ...message, key: 5 }]) {
      expect(chrome.message(other)).toEqual([]);
    }
    expect(received).toEqual([]);
  });

  it('stops listening with its subscriber', () => {
    stop();

    expect(chrome.messageListenerCount).toBe(0);
  });
});
