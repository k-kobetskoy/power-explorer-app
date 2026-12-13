import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider, LoginResult, TokenResult } from '../auth-provider';
import { getElectronApi, requireElectronApi } from './electron-api';

@Injectable()
export class ElectronAuthProvider extends AuthProvider {
  private readonly accountChanged = new Subject<AccountInfo | null>();
  readonly activeAccountChanged$: Observable<AccountInfo | null> = this.accountChanged.asObservable();

  constructor(ngZone: NgZone) {
    super();
    // IPC callbacks arrive outside Angular's zone, so views would not update without run()
    getElectronApi()?.receive('account-changed', (account: AccountInfo) =>
      ngZone.run(() => this.accountChanged.next(account || null)));
  }

  async getToken(environment: EnvironmentModel): Promise<TokenResult> {
    return requireElectronApi().auth.getToken(environment);
  }

  async login(environment: EnvironmentModel): Promise<LoginResult> {
    const result = await requireElectronApi().auth.login(environment);
    return { success: result.success, account: result.account, error: result.error };
  }

  async signIn(): Promise<LoginResult> {
    const result = await requireElectronApi().auth.signIn();
    return { success: result.success, account: result.account, error: result.error };
  }

  async logout(): Promise<void> {
    await requireElectronApi().auth.logout();
  }

  async getActiveAccount(): Promise<AccountInfo | null> {
    return requireElectronApi().auth.getActiveAccount();
  }

  async handleRedirect(params: Record<string, string>): Promise<boolean> {
    const result = await requireElectronApi().auth.handleRedirect(params);
    return result.success;
  }
}
