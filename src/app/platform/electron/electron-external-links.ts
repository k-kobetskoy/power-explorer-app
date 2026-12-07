import { DOCUMENT, Inject, Injectable } from '@angular/core';
import { ExternalLinks } from '../external-links';
import { getElectronApi } from './electron-api';

@Injectable()
export class ElectronExternalLinks extends ExternalLinks {
  constructor(@Inject(DOCUMENT) private document: Document) {
    super();
  }

  open(url: string): void {
    const api = getElectronApi();

    if (api?.isElectron) {
      api.openExternal(url).catch(err => {
        console.error('Failed to open external URL:', err);
      });
    } else {
      // Standard browser behavior - open in new tab/window
      const newWindow = this.document.defaultView?.open(url, '_blank');

      // Add security attributes
      if (newWindow) {
        newWindow.opener = null;
        newWindow.focus();
      }
    }
  }
}
