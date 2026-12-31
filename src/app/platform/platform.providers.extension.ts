import { HashLocationStrategy, LocationStrategy } from '@angular/common';
import { Provider } from '@angular/core';
import { AuthProvider } from './auth-provider';
import { ConnectionStore } from './connection-store';
import { ExternalLinks } from './external-links';
import { PlatformInfo } from './platform-info';
import { Updater } from './updater';
import { SharedLinks } from './shared-links';
import { ExtensionSharedLinks } from './extension/extension-shared-links';
import { ExtensionAuthProvider } from './extension/extension-auth-provider';
import { ExtensionConnectionStore } from './extension/extension-connection-store';
import { ExtensionExternalLinks } from './extension/extension-external-links';
import { ExtensionPlatformInfo } from './extension/extension-platform-info';
import { ExtensionUpdater } from './extension/extension-updater';
import { EnvironmentDiscovery } from './environment-discovery';
import { ExtensionEnvironmentDiscovery } from './extension/extension-environment-discovery';

/**
 * The `extension` build uses this file in place of platform.providers.ts (angular.json fileReplacements).
 */
export const PLATFORM_PROVIDERS: Provider[] = [
  { provide: AuthProvider, useClass: ExtensionAuthProvider },
  { provide: ConnectionStore, useClass: ExtensionConnectionStore },
  { provide: EnvironmentDiscovery, useClass: ExtensionEnvironmentDiscovery },
  { provide: PlatformInfo, useClass: ExtensionPlatformInfo },
  { provide: Updater, useClass: ExtensionUpdater },
  { provide: SharedLinks, useClass: ExtensionSharedLinks },
  { provide: ExternalLinks, useClass: ExtensionExternalLinks },
  // There is no server behind the pages: reloading a path such as /querybuilder would find no file
  // Relies on `baseHref: "index.html"` of the build: with "./" the routes would drop the file name too
  { provide: LocationStrategy, useClass: HashLocationStrategy },
];
