import { Injectable, NgZone } from '@angular/core';
import { Observable, Subject } from 'rxjs';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider, LoginResult, SessionAccount, TokenResult } from '../auth-provider';
import { getElectronApi, requireElectronApi } from './electron-api';

@Injectable()
export class ElectronAuthProvider extends AuthProvider {
  private readonly accountChanged = new Subject<SessionAccount>();
  readonly activeAccountChanged$: Observable<SessionAccount> = this.accountChanged.asObservable();
  private readonly signInCompleted = new Subject<string>();
  readonly signInCompleted$: Observable<string> = this.signInCompleted.asObservable();

  constructor(ngZone: NgZone) {
    super();
    // IPC callbacks arrive outside Angular's zone, so views would not update without run()
    getElectronApi()?.receive('account-changed', (sessionId: string, account: AccountInfo) =>
      ngZone.run(() => this.accountChanged.next({ sessionId, account: account || null })));
    getElectronApi()?.receive('sign-in-completed', (sessionId: string) =>
      ngZone.run(() => this.signInCompleted.next(sessionId)));
  }

  async getToken(sessionId: string, environment: EnvironmentModel): Promise<TokenResult> {
    return requireElectronApi().auth.getToken(sessionId, environment);
  }

  async login(sessionId: string, environment: EnvironmentModel): Promise<LoginResult> {
    return toLoginResult(await requireElectronApi().auth.login(sessionId, environment));
  }

  async signIn(sessionId: string): Promise<LoginResult> {
    return toLoginResult(await requireElectronApi().auth.signIn(sessionId));
  }

  async signInWithAnotherAccount(sessionId: string): Promise<LoginResult> {
    return toLoginResult(await requireElectronApi().auth.signInWithAnotherAccount(sessionId));
  }

  async getAccounts(): Promise<AccountInfo[]> {
    return requireElectronApi().auth.getAccounts();
  }

  async useAccount(sessionId: string, accountId: string): Promise<LoginResult> {
    return toLoginResult(await requireElectronApi().auth.useAccount(sessionId, accountId));
  }

  async logout(sessionId: string): Promise<void> {
    await requireElectronApi().auth.logout(sessionId);
  }

  async copySession(sessionId: string, newSessionId: string): Promise<void> {
    const { success, error } = await requireElectronApi().auth.copySession(sessionId, newSessionId);
    if (!success) {
      throw new Error(error);
    }
  }

  async closeSession(sessionId: string): Promise<void> {
    await requireElectronApi().auth.closeSession(sessionId);
  }

  async reopenSession(sessionId: string): Promise<void> {
    const { success, error } = await requireElectronApi().auth.reopenSession(sessionId);
    if (!success) {
      throw new Error(error);
    }
  }

  async startSession(tabIds: string[]): Promise<string[]> {
    return requireElectronApi().auth.startSession(tabIds);
  }

  // The app has one window
  async claimSession(): Promise<void> { }

  async getActiveAccount(sessionId: string): Promise<AccountInfo | null> {
    return requireElectronApi().auth.getActiveAccount(sessionId);
  }
}

function toLoginResult({ success, account, error }: LoginResult): LoginResult {
  return { success, account, error };
}
