import { Injectable, NgZone, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { SharedLink, isSharedLink } from '../../../../shared/share-link';
import { SharedLinks } from '../shared-links';
import { CHROME_API, ChromeMessageListener } from './chrome-api';

/**
 * The site hands a link to the service worker (extension/background.js), which passes it to one tab of the app and
 * tries again until that tab answers.
 */
@Injectable()
export class ExtensionSharedLinks extends SharedLinks {
  private readonly chrome = inject(CHROME_API);
  private readonly zone = inject(NgZone);

  readonly links$ = new Observable<SharedLink>(subscriber => {
    const { runtime, tabs } = this.chrome;
    let listener: ChromeMessageListener | undefined;

    void tabs.getCurrent().then(ownTab => {
      if (subscriber.closed || ownTab?.id === undefined) return;

      listener = (message, sender, respond) => {
        // Only the service worker may hand over a link: a page of the extension has a tab
        if (sender.id !== runtime.id || sender.tab) return;

        const { type, tabId, id, key } = (message ?? {}) as { type?: unknown, tabId?: unknown, id?: unknown, key?: unknown };
        const link = { id, key };
        if (type !== 'shared-query' || tabId !== ownTab.id || !isSharedLink(link)) return;

        respond({ ok: true });
        this.zone.run(() => subscriber.next(link));
      };
      runtime.onMessage.addListener(listener);
    });

    return () => {
      if (listener) runtime.onMessage.removeListener(listener);
    };
  });
}
