import { Inject, Injectable, NgZone } from '@angular/core';
import { NEVER, Observable, Subject } from 'rxjs';
import { filter } from 'rxjs/operators';
import { toEnvironmentModel } from '../../../../electron/dataverse-hosts';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider } from '../auth-provider';
import { ConnectionStore } from '../connection-store';
import { CHROME_API, ChromeApi } from './chrome-api';

const ENVIRONMENTS_KEY = 'environments';
const ACTIVE_KEY = 'activeEnvironment';
const MAX_ENVIRONMENTS = 6;

/** Environments in `chrome.storage.local`. Addresses and names only, no secrets */
@Injectable()
export class ExtensionConnectionStore extends ConnectionStore {
  private readonly activeChanged = new Subject<EnvironmentModel | null>();
  readonly activeChanged$: Observable<EnvironmentModel | null> = this.activeChanged.asObservable();
  /** No stages here: the dialog shows only that it is connecting */
  readonly connectStage$ = NEVER;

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

  async connect(environment: EnvironmentModel): Promise<boolean> {
    const model = toEnvironmentModel(environment);
    if (!model) {
      return false;
    }

    const token = await this.authProvider.getToken(model);
    if (token.loginRequired || token.refused) {
      // Connecting is the user's own action, so signing in here is expected.
      // A refusal can mean the account belongs to another tenant
      if (!(await this.authProvider.login(model)).success) {
        return false;
      }
    } else if (!token.success) {
      return false;
    }

    const others = (await this.getEnvironments()).filter(saved => saved.url !== model.url);
    await this.chrome.storage.local.set({
      [ENVIRONMENTS_KEY]: [model, ...others].slice(0, MAX_ENVIRONMENTS),
      [ACTIVE_KEY]: model
    });
    this.ngZone.run(() => this.activeChanged.next(model));
    return true;
  }

  private async disconnect(): Promise<void> {
    await this.chrome.storage.local.remove(ACTIVE_KEY);
    this.ngZone.run(() => this.activeChanged.next(null));
  }
}
