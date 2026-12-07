import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { EnvironmentModel } from '../../models/environment-model';
import { ConnectionStore } from '../connection-store';
import { getElectronApi, requireElectronApi } from './electron-api';

@Injectable()
export class ElectronConnectionStore extends ConnectionStore {
  private readonly activeChanged = new Subject<EnvironmentModel | null>();
  readonly activeChanged$: Observable<EnvironmentModel | null> = this.activeChanged.asObservable();

  constructor(ngZone: NgZone) {
    super();
    // IPC callbacks arrive outside Angular's zone, so views would not update without run()
    getElectronApi()?.receive('environment-changed', (environment: EnvironmentModel) =>
      ngZone.run(() => this.activeChanged.next(environment || null)));
  }

  async getEnvironments(): Promise<EnvironmentModel[]> {
    const api = getElectronApi();
    if (!api) {
      return [];
    }
    const result = await api.environment.getModels();
    return result.environments;
  }

  async connect(environment: EnvironmentModel): Promise<boolean> {
    const result = await requireElectronApi().environment.setActive(environment);
    return result.success;
  }

  async getActive(): Promise<EnvironmentModel | null> {
    const result = await requireElectronApi().environment.getActive();
    return result.success && result.environment ? result.environment : null;
  }
}
