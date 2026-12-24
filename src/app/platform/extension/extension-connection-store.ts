import { Inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import type { ConnectResult } from '../../../../shared/connect-environment';
import { toEnvironmentModel } from '../../../../shared/dataverse-hosts';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider } from '../auth-provider';
import { ConnectionStore, SessionEnvironment } from '../connection-store';
import { CHROME_API, ChromeApi } from './chrome-api';
import type { ExtensionAuthProvider } from './extension-auth-provider';

const ENVIRONMENTS_KEY = 'environments';

/** Environments in `chrome.storage.local`. Addresses and names only, no secrets */
@Injectable()
export class ExtensionConnectionStore extends ConnectionStore {
  readonly activeChanged$: Observable<SessionEnvironment>;
  readonly signInStarted$: Observable<string>;
  // The build for the extension provides this class as the AuthProvider; it holds the sessions
  private readonly auth: ExtensionAuthProvider;

  constructor(@Inject(CHROME_API) private chrome: ChromeApi, authProvider: AuthProvider) {
    super();
    this.auth = authProvider as ExtensionAuthProvider;
    this.activeChanged$ = this.auth.environmentChanged$;
    this.signInStarted$ = this.auth.signInStarted$;
  }

  async getEnvironments(): Promise<EnvironmentModel[]> {
    return this.auth.recentEnvironments();
  }

  async getActive(sessionId: string): Promise<EnvironmentModel | null> {
    return toEnvironmentModel(await this.auth.sessions.activeEnvironment(sessionId));
  }

  async connect(sessionId: string, environment: EnvironmentModel): Promise<ConnectResult> {
    return this.auth.sessions.connect(sessionId, environment);
  }

  async remove(environment: EnvironmentModel): Promise<void> {
    const url = toEnvironmentModel(environment)?.url;
    const others = (await this.getEnvironments()).filter(saved => saved.url !== url);
    await this.chrome.storage.local.set({ [ENVIRONMENTS_KEY]: others });
  }
}
