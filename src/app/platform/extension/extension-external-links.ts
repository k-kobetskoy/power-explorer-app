import { Inject, Injectable } from '@angular/core';
import { ExternalLinks } from '../external-links';
import { CHROME_API, ChromeApi } from './chrome-api';

/** Opens https addresses in a browser tab; anything else is rejected */
@Injectable()
export class ExtensionExternalLinks extends ExternalLinks {
  constructor(@Inject(CHROME_API) private chrome: ChromeApi) {
    super();
  }

  open(url: string): void {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    if (parsed.protocol !== 'https:') {
      return;
    }

    // The app window cannot hold tabs, so the tab lands in another window: bring that one forward
    this.chrome.tabs.create({ url: parsed.href })
      .then(tab => this.chrome.windows.update(tab.windowId, { focused: true }))
      .catch(err => console.error('Failed to open external URL:', err?.message));
  }
}
