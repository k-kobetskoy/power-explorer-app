import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import type { ConnectResult } from '../../../../shared/connect-environment';
import { EnvironmentModel } from '../../models/environment-model';
import { ConnectionStore, SessionEnvironment } from '../connection-store';
import { getElectronApi, requireElectronApi } from './electron-api';

@Injectable()
export class ElectronConnectionStore extends ConnectionStore {
  private readonly activeChanged = new Subject<SessionEnvironment>();
  readonly activeChanged$: Observable<SessionEnvironment> = this.activeChanged.asObservable();
  private readonly signInStarted = new Subject<string>();
  readonly signInStarted$: Observable<string> = this.signInStarted.asObservable();

  constructor(ngZone: NgZone) {
    super();
    // IPC callbacks arrive outside Angular's zone, so views would not update without run()
    getElectronApi()?.receive('environment-changed', (sessionId: string, environment: EnvironmentModel) =>
      ngZone.run(() => this.activeChanged.next({ sessionId, environment: environment || null })));
    getElectronApi()?.receive('sign-in-started', (sessionId: string) => ngZone.run(() => this.signInStarted.next(sessionId)));
  }

  async getEnvironments(): Promise<EnvironmentModel[]> {
    const api = getElectronApi();
    if (!api) {
      return [];
    }
    const result = await api.environment.getModels();
    return result.environments ?? [];
  }

  async connect(sessionId: string, environment: EnvironmentModel): Promise<ConnectResult> {
    return requireElectronApi().environment.setActive(sessionId, environment);
  }

  async remove(environment: EnvironmentModel): Promise<void> {
    const result = await requireElectronApi().environment.deleteModel(environment);
    if (!result.success) {
      throw new Error(result.error);
    }
  }

  async getActive(sessionId: string): Promise<EnvironmentModel | null> {
    const result = await requireElectronApi().environment.getActive(sessionId);
    return result.success && result.environment ? result.environment : null;
  }
}
