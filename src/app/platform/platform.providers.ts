import { Provider } from '@angular/core';
import { AuthProvider } from './auth-provider';
import { ConnectionStore } from './connection-store';
import { ExternalLinks } from './external-links';
import { PlatformInfo } from './platform-info';
import { Updater } from './updater';
import { SharedLinks } from './shared-links';
import { ElectronSharedLinks } from './electron/electron-shared-links';
import { ElectronAuthProvider } from './electron/electron-auth-provider';
import { ElectronConnectionStore } from './electron/electron-connection-store';
import { ElectronExternalLinks } from './electron/electron-external-links';
import { ElectronPlatformInfo } from './electron/electron-platform-info';
import { ElectronUpdater } from './electron/electron-updater';
import { EnvironmentDiscovery } from './environment-discovery';
import { ElectronEnvironmentDiscovery } from './electron/electron-environment-discovery';

/**
 * Every platform-specific implementation in one place.
 * A build for another host replaces this file (angular.json fileReplacements).
 */
export const PLATFORM_PROVIDERS: Provider[] = [
  { provide: AuthProvider, useClass: ElectronAuthProvider },
  { provide: ConnectionStore, useClass: ElectronConnectionStore },
  { provide: EnvironmentDiscovery, useClass: ElectronEnvironmentDiscovery },
  { provide: PlatformInfo, useClass: ElectronPlatformInfo },
  { provide: Updater, useClass: ElectronUpdater },
  { provide: SharedLinks, useClass: ElectronSharedLinks },
  { provide: ExternalLinks, useClass: ElectronExternalLinks },
];
