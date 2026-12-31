import { Injectable } from '@angular/core';
import { updateModeFor } from '../../../../shared/desktop-platform';
import { PlatformInfo } from '../platform-info';
import { getElectronApi } from './electron-api';

@Injectable()
export class ElectronPlatformInfo extends PlatformInfo {
  readonly kind = 'desktop';
  readonly supportsUpdates = !!getElectronApi();
  readonly manualUpdates = updateModeFor(getElectronApi()?.platform ?? '') === 'manual';
}
