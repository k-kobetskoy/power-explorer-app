import { Injectable } from '@angular/core';
import { PlatformInfo } from '../platform-info';

@Injectable()
export class ExtensionPlatformInfo extends PlatformInfo {
  readonly kind = 'extension';
  readonly supportsUpdates = false;

  appReady(): void {
    // The browser does not wait for the page
  }
}
