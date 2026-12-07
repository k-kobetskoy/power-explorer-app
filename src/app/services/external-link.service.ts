import { Injectable } from '@angular/core';
import { ExternalLinks } from '../platform/external-links';

@Injectable({
  providedIn: 'root'
})
export class ExternalLinkService {
  constructor(private externalLinks: ExternalLinks) {}

  /**
   * Opens a URL outside the app, the way the current platform does it
   */
  openExternalLink(url: string): void {
    // Make sure the URL is valid
    if (!url) return;

    this.externalLinks.open(url);
  }
}
