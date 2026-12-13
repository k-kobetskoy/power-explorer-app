import { Injectable } from '@angular/core';
import { DISCOVERY_ORIGIN, DiscoveryResult, discoverEnvironments } from '../../../../electron/discovery';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider } from '../auth-provider';
import { EnvironmentDiscovery } from '../environment-discovery';

/** Called from the extension page, which the host permissions let past CORS */
@Injectable()
export class ExtensionEnvironmentDiscovery extends EnvironmentDiscovery {
  constructor(private authProvider: AuthProvider) {
    super();
  }

  async discover(): Promise<DiscoveryResult> {
    const token = await this.authProvider.getToken({ apiUrl: DISCOVERY_ORIGIN } as EnvironmentModel);
    return discoverEnvironments(token, (url, init) => fetch(url, init));
  }
}
