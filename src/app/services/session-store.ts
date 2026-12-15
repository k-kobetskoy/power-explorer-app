import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, Subject, distinctUntilChanged } from 'rxjs';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';

/**
 * The environment and the account the app works with. Everyone reads it through the streams and
 * getters below; the writers are meant for `SessionService` only (and for tests that need a session).
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly environmentSubject = new BehaviorSubject<EnvironmentModel | null>(null);
  private readonly accountSubject = new BehaviorSubject<AccountInfo | null>(null);
  private readonly signInCompletedSubject = new Subject<void>();

  /** The active environment, null while there is none. Emits when the environment object changes. */
  readonly environment$: Observable<EnvironmentModel | null> = this.environmentSubject.pipe(distinctUntilChanged());

  /** The signed-in account, null while there is none. */
  readonly account$: Observable<AccountInfo | null> = this.accountSubject.pipe(distinctUntilChanged());

  /**
   * Emits after a sign-in succeeded. Requests that were waiting for it send themselves again; the
   * environment and the account are not published a second time for this.
   */
  readonly signInCompleted$: Observable<void> = this.signInCompletedSubject.asObservable();

  get environment(): EnvironmentModel | null {
    return this.environmentSubject.value;
  }

  get account(): AccountInfo | null {
    return this.accountSubject.value;
  }

  setEnvironment(environment: EnvironmentModel | null): void {
    this.environmentSubject.next(environment);
  }

  setAccount(account: AccountInfo | null): void {
    this.accountSubject.next(account);
  }

  announceSignInCompleted(): void {
    this.signInCompletedSubject.next();
  }
}
