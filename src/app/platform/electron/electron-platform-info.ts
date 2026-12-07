import { Injectable } from '@angular/core';
import { PlatformInfo } from '../platform-info';
import { getElectronApi } from './electron-api';

@Injectable()
export class ElectronPlatformInfo extends PlatformInfo {
  readonly kind = 'desktop';
  readonly supportsUpdates = !!getElectronApi();

  appReady(): void {
    getElectronApi()?.send('app-ready');
  }
}
