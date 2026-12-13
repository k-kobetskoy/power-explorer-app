import { Inject, Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { filter } from 'rxjs/operators';
import { ConnectResult, establishConnection, invalidUrlFailure, supersededFailure } from '../../../../shared/connect-environment';
import { MAX_RECENT_ENVIRONMENTS, withRecentEnvironment } from '../../../../shared/auth-policy';
import { toEnvironmentModel } from '../../../../shared/dataverse-hosts';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider } from '../auth-provider';
import { ConnectionStore } from '../connection-store';
import { CHROME_API, ChromeApi } from './chrome-api';
import type { ExtensionAuthProvider } from './extension-auth-provider';

const ENVIRONMENTS_KEY = 'environments';
const ACTIVE_KEY = 'activeEnvironment';

/** Environments in `chrome.storage.local`. Addresses and names only, no secrets */
@Injectable()
export class ExtensionConnectionStore extends ConnectionStore {
  private readonly activeChanged = new Subject<EnvironmentModel | null>();
  readonly activeChanged$: Observable<EnvironmentModel | null> = this.activeChanged.asObservable();
  private readonly signInStarted = new Subject<void>();
  readonly signInStarted$: Observable<void> = this.signInStarted.asObservable();
  // Counts connects and logouts: only the latest connect may change the active environment
  private connectAttempt = 0;

  constructor(
    @Inject(CHROME_API) private chrome: ChromeApi,
    private authProvider: AuthProvider,
    private ngZone: NgZone
  ) {
    super();
    // As on the desktop, signing out also disconnects: the next start has no active environment
    authProvider.activeAccountChanged$
      .pipe(filter(account => !account))
      .subscribe(() => this.disconnect());
  }

  async getEnvironments(): Promise<EnvironmentModel[]> {
    const stored = (await this.chrome.storage.local.get(ENVIRONMENTS_KEY))[ENVIRONMENTS_KEY] ?? [];
    return stored.map(toEnvironmentModel).filter(Boolean);
  }

  async getActive(): Promise<EnvironmentModel | null> {
    return toEnvironmentModel((await this.chrome.storage.local.get(ACTIVE_KEY))[ACTIVE_KEY]);
  }

  async connect(environment: EnvironmentModel): Promise<ConnectResult> {
    const model = toEnvironmentModel(environment);
    if (!model) {
      return invalidUrlFailure();
    }

    const attempt = ++this.connectAttempt;
    // The build for the extension provides this class as the AuthProvider
    const restoreSession = await (this.authProvider as ExtensionAuthProvider).rememberSession();
    const result = await establishConnection(model.apiUrl, {
      getToken: () => this.authProvider.getToken(model),
      signIn: () => this.authProvider.login(model),
      onSignIn: () => this.ngZone.run(() => this.signInStarted.next()),
      fetch: (url, init) => fetch(url, init)
    });

    if (attempt !== this.connectAttempt) {
      return supersededFailure();
    }
    if (!result.success) {
      await restoreSession();
      return result;
    }

    const recent = withRecentEnvironment(await this.getEnvironments(), model, MAX_RECENT_ENVIRONMENTS);
    await this.chrome.storage.local.set({
      [ENVIRONMENTS_KEY]: recent,
      [ACTIVE_KEY]: model
    });
    this.ngZone.run(() => this.activeChanged.next(model));
    return result;
  }

  async remove(environment: EnvironmentModel): Promise<void> {
    const url = toEnvironmentModel(environment)?.url;
    const others = (await this.getEnvironments()).filter(saved => saved.url !== url);
    await this.chrome.storage.local.set({ [ENVIRONMENTS_KEY]: others });
  }

  private async disconnect(): Promise<void> {
    this.connectAttempt++;
    await this.chrome.storage.local.remove(ACTIVE_KEY);
    this.ngZone.run(() => this.activeChanged.next(null));
  }
}
