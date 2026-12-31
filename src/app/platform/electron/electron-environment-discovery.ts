import { Injectable } from '@angular/core';
import type { DiscoveryResult } from '../../../../shared/discovery';
import { EnvironmentDiscovery } from '../environment-discovery';
import { requireElectronApi } from './electron-api';

/** The main process calls the discovery service, so no discovery token reaches the window */
@Injectable()
export class ElectronEnvironmentDiscovery extends EnvironmentDiscovery {
  async discover(sessionId: string): Promise<DiscoveryResult> {
    return requireElectronApi().environment.discover(sessionId);
  }
}
