import { Inject, Injectable } from '@angular/core';

import { BehaviorSubject, Observable, from, of } from 'rxjs';
import { map, catchError, tap, finalize, switchMap } from 'rxjs/operators';
import { ACTIVE_ENVIRONMENT_MODEL, ACTIVE_ACCOUNT_MODEL } from '../models/tokens';
import { EnvironmentModel } from '../models/environment-model';
import { AccountInfo } from '../models/account-info';
import { NotificationService } from './notification.service';
import { AuthProvider, LoginResult, TokenResult } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { ErrorDialogService } from './error-dialog.service';
import { isSameEnvironment } from './environment-url';
import { ConnectResult, connectFailure } from '../../../electron/connect-environment';
import { CacheStorageService } from './data-sorage/cache-storage.service';

/** No account yet counts as the same: there is nothing loaded for it to drop. */
function isSameAccount(previous: AccountInfo | null, next: AccountInfo | null): boolean {
  if (!previous || !next) {
    return !previous;
  }
  // The extension knows the display name only
  const identity = (account: AccountInfo) => account.homeAccountId ?? account.username ?? account.name;
  return identity(previous) === identity(next);
}

@Injectable({ providedIn: 'root' })

export class DesktopAuthService {
  private signInPromptOpen = false;
  private signInsInProgress = 0;

  constructor(
    @Inject(ACTIVE_ENVIRONMENT_MODEL) private activeEnvironmentModel: BehaviorSubject<EnvironmentModel>,
    @Inject(ACTIVE_ACCOUNT_MODEL) private activeAccount: BehaviorSubject<AccountInfo>,
    private authProvider: AuthProvider,
    private connectionStore: ConnectionStore,
    private notificationService: NotificationService,
    private errorDialogService: ErrorDialogService,
    private cacheStorage: CacheStorageService
  ) {
    this.initializeListeners();
  }

  private initializeListeners(): void {
    // Active environment changes announced by the platform
    this.connectionStore.activeChanged$.subscribe(environment => {
      this.publishEnvironment(environment || null);
    });

    // Active account changes announced by the platform
    this.authProvider.activeAccountChanged$.subscribe(account => {
      this.activeAccount.next(account || null);
    });
  }

  // The platform announces a change and the call that caused it returns the same model:
  // publishing it twice would restart every request that follows the environment
  private publishEnvironment(environment: EnvironmentModel | null): void {
    const current = this.activeEnvironmentModel.value;
    const unchanged = current?.apiUrl === environment?.apiUrl
      && current?.url === environment?.url
      && current?.friendlyName === environment?.friendlyName;

    if (!unchanged) {
      // Metadata is kept for one environment: switching to another one drops it, while the same
      // environment published again (after a sign-in) keeps it
      if (current && (!environment || !isSameEnvironment(current, environment))) {
        this.cacheStorage.clear();
      }
      this.activeEnvironmentModel.next(environment);
    }
  }

  /**
   * Handle auth redirect params
   * @param params URL parameters from the redirect
   */
  handleAuthRedirect(params: Record<string, string>): Observable<boolean> {
    return from(this.authProvider.handleRedirect(params)).pipe(
      catchError(error => {
        console.error('[ELECTRON-AUTH] Error handling redirect:', error);
        return of(false);
      })
    );
  }

  /** A failure is returned, not announced: the caller shows it next to what the user picked */
  setActiveEnvironment(environmentModel: EnvironmentModel): Observable<ConnectResult> {
    // Connecting may sign in by itself: no prompt on top of it
    this.signInsInProgress++;

    return from(this.connectionStore.connect(environmentModel)).pipe(
      finalize(() => this.signInsInProgress--),
      tap(result => {
        if (result.success) {
          this.publishEnvironment(environmentModel);
          this.notificationService.showSuccess(`Connected to ${environmentModel.friendlyName}`);
        }
        this.updateActiveAccount();
      }),
      catchError(error => {
        console.error('[ELECTRON-AUTH] Error setting environment URL:', error);
        return of(connectFailure('unknown', 'Could not connect to the environment.', error?.message || error?.error));
      })
    );
  }

  /** Emits when connecting goes on to an interactive sign-in */
  get connectSignInStarted$(): Observable<void> {
    return this.connectionStore.signInStarted$;
  }

  /** Signs in an account without choosing an environment */
  signIn(): Observable<LoginResult> {
    this.signInsInProgress++;

    return from(this.authProvider.signIn()).pipe(
      finalize(() => this.signInsInProgress--),
      tap(result => {
        if (result.success) {
          // Another account may have other permissions: what was loaded for the previous one is not kept
          if (!isSameAccount(this.activeAccount.value, result.account)) {
            this.cacheStorage.clear();
          }
          this.activeAccount.next(result.account);
          // Publishing the environment again re-sends the requests that were waiting for a sign-in
          const current = this.activeEnvironmentModel.value;
          if (current) {
            this.activeEnvironmentModel.next(current);
          }
        }
      }),
      catchError(error => of<LoginResult>({ success: false, error: error?.message || error?.error || 'Unknown error' }))
    );
  }

  getEnvironments(): Observable<EnvironmentModel[]> {
    return from(this.connectionStore.getEnvironments());
  }

  removeEnvironment(environmentModel: EnvironmentModel): Observable<void> {
    return from(this.connectionStore.remove(environmentModel));
  }

  updateActiveAccount(): void {
    from(this.authProvider.getActiveAccount())
      .pipe(
        catchError(error => {
          console.error('[DESKTOP-AUTH] Error getting the active account:', error?.message);
          return of(null);
        })
      )
      .subscribe(account => {
        this.activeAccount.next(account);
      });
  }

  updateActiveEnvironment(): void {
    from(this.connectionStore.getActive()).subscribe(environment => {
      if (environment) {
        this.publishEnvironment(environment);
      }
    });
  }

  /**
   * Initiate the login process
   */
  login(environmentModel: EnvironmentModel): Observable<boolean> {
    this.signInsInProgress++;

    // A failed or abandoned sign-in leaves the active environment and account as they are
    return from(this.authProvider.login(environmentModel)).pipe(
      finalize(() => this.signInsInProgress--),
      tap(result => {
        if (result.success) {
          this.activeAccount.next(result.account);
          // Publishing the environment again re-sends the requests that were waiting for this sign-in.
          // If the user moved to another environment or logged out meanwhile, leave that as it is
          const current = this.activeEnvironmentModel.value;
          if (current && isSameEnvironment(current, environmentModel)) {
            this.activeEnvironmentModel.next(current);
          }
          this.notificationService.showSuccess(`Successfully logged in to ${environmentModel.friendlyName}`);
        } else {
          this.notificationService.showError(`Login failed: ${result.error || 'Unknown error'}`);
        }
      }),
      map(result => result.success),
      catchError(error => {
        this.notificationService.showError('Login error: ' + (error.message || 'Unknown error'));
        return of(false);
      })
    );
  }

  /**
   * Ask the user to sign in again. Does nothing while a prompt is open or a sign-in is running,
   * so any number of failed requests produce one prompt.
   */
  offerSignIn(environmentModel: EnvironmentModel): void {
    if (this.signInPromptOpen || this.signInsInProgress > 0) {
      return;
    }
    this.signInPromptOpen = true;

    this.errorDialogService.showError({
      title: 'Sign in required',
      message: `Sign in to continue working with ${environmentModel.friendlyName}.`,
      actionLabel: 'Sign in'
    }).afterClosed().pipe(
      tap(() => this.signInPromptOpen = false),
      switchMap(accepted => accepted ? this.login(environmentModel) : of(false))
    ).subscribe();
  }

  /**
   * Get an access token for the specified environment
   */
  getToken(environmentModel: EnvironmentModel): Observable<TokenResult> {
    const unavailable: TokenResult = { success: false, error: 'Could not get an access token' };

    return from(this.authProvider.getToken(environmentModel)).pipe(
      catchError(() => of(unavailable))
    );
  }

  /**
   * Log the user out
   */
  logout(): Observable<boolean> {
    return from(this.authProvider.logout()).pipe(
      tap(() => this.endSession()),
      map(() => true),
      catchError(error => {
        this.endSession();
        return of(true); // Always consider logout successful
      })
    );
  }

  private endSession(): void {
    // The next account may have other permissions: nothing loaded for this one is kept
    this.cacheStorage.clear();
    this.activeAccount.next(null);
    this.activeEnvironmentModel.next(null);
    this.notificationService.showInfo('You have been logged out');
  }

}
