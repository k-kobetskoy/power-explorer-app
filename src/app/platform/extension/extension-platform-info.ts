import { Injectable } from '@angular/core';
import { PlatformInfo } from '../platform-info';

@Injectable()
export class ExtensionPlatformInfo extends PlatformInfo {
  readonly kind = 'extension';
  readonly supportsUpdates = false;
  readonly manualUpdates = false;
}
