import { Provider } from '@angular/core';
import { AuthProvider } from './auth-provider';
import { ConnectionStore } from './connection-store';
import { ExternalLinks } from './external-links';
import { PlatformInfo } from './platform-info';
import { Updater } from './updater';
import { ElectronAuthProvider } from './electron/electron-auth-provider';
import { ElectronConnectionStore } from './electron/electron-connection-store';
import { ElectronExternalLinks } from './electron/electron-external-links';
import { ElectronPlatformInfo } from './electron/electron-platform-info';
import { ElectronUpdater } from './electron/electron-updater';

/**
 * Every platform-specific implementation in one place.
 * A build for another host replaces this file (angular.json fileReplacements).
 */
export const PLATFORM_PROVIDERS: Provider[] = [
  { provide: AuthProvider, useClass: ElectronAuthProvider },
  { provide: ConnectionStore, useClass: ElectronConnectionStore },
  { provide: PlatformInfo, useClass: ElectronPlatformInfo },
  { provide: Updater, useClass: ElectronUpdater },
  { provide: ExternalLinks, useClass: ElectronExternalLinks },
];
