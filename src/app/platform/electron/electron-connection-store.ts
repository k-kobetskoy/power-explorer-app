import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import type { ConnectResult } from '../../../../shared/connect-environment';
import { EnvironmentModel } from '../../models/environment-model';
import { ConnectionStore } from '../connection-store';
import { getElectronApi, requireElectronApi } from './electron-api';

@Injectable()
export class ElectronConnectionStore extends ConnectionStore {
  private readonly activeChanged = new Subject<EnvironmentModel | null>();
  readonly activeChanged$: Observable<EnvironmentModel | null> = this.activeChanged.asObservable();
  private readonly signInStarted = new Subject<void>();
  readonly signInStarted$: Observable<void> = this.signInStarted.asObservable();

  constructor(ngZone: NgZone) {
    super();
    // IPC callbacks arrive outside Angular's zone, so views would not update without run()
    getElectronApi()?.receive('environment-changed', (environment: EnvironmentModel) =>
      ngZone.run(() => this.activeChanged.next(environment || null)));
    getElectronApi()?.receive('sign-in-started', () => ngZone.run(() => this.signInStarted.next()));
  }

  async getEnvironments(): Promise<EnvironmentModel[]> {
    const api = getElectronApi();
    if (!api) {
      return [];
    }
    const result = await api.environment.getModels();
    return result.environments ?? [];
  }

  async connect(environment: EnvironmentModel): Promise<ConnectResult> {
    return requireElectronApi().environment.setActive(environment);
  }

  async remove(environment: EnvironmentModel): Promise<void> {
    const result = await requireElectronApi().environment.deleteModel(environment);
    if (!result.success) {
      throw new Error(result.error);
    }
  }

  async getActive(): Promise<EnvironmentModel | null> {
    const result = await requireElectronApi().environment.getActive();
    return result.success && result.environment ? result.environment : null;
  }
}
