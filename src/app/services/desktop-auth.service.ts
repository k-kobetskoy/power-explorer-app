import { Inject, Injectable } from '@angular/core';

import { BehaviorSubject, Observable, from, of } from 'rxjs';
import { map, catchError, tap, finalize, switchMap } from 'rxjs/operators';
import { ACTIVE_ENVIRONMENT_MODEL, ACTIVE_ACCOUNT_MODEL } from '../models/tokens';
import { EnvironmentModel } from '../models/environment-model';
import { AccountInfo } from '../models/account-info';
import { NotificationService } from './notification.service';
import { AuthProvider, TokenResult } from '../platform/auth-provider';
import { ConnectionStore, ConnectStage } from '../platform/connection-store';
import { ErrorDialogService } from './error-dialog.service';
import { isSameEnvironment } from './environment-url';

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
    private errorDialogService: ErrorDialogService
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

  /** The step the latest setActiveEnvironment() has reached */
  get connectStage$(): Observable<ConnectStage> {
    return this.connectionStore.connectStage$;
  }

  setActiveEnvironment(environmentModel: EnvironmentModel): Observable<boolean> {
    // Connecting may sign in by itself: no prompt on top of it
    this.signInsInProgress++;

    return from(this.connectionStore.connect(environmentModel)).pipe(
      finalize(() => this.signInsInProgress--),
      map(success => {

        if (success) {
          this.publishEnvironment(environmentModel);
          this.notificationService.showSuccess(`Connected to ${environmentModel.friendlyName}`);
        } else {
          this.notificationService.showError(`Failed to connect to ${environmentModel.friendlyName}`);
        }

        this.updateActiveAccount();

        return success;
      }),
      catchError(error => {
        console.error('[ELECTRON-AUTH] Error setting environment URL:', error);
        this.notificationService.showError(`Error connecting to ${environmentModel.friendlyName}`);
        return of(false);
      })
    );
  }

  getEnvironments(): Observable<EnvironmentModel[]> {
    return from(this.connectionStore.getEnvironments());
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
      tap(() => {
        this.activeAccount.next(null);
        this.activeEnvironmentModel.next(null);
        this.notificationService.showInfo('You have been logged out');
      }),
      map(() => true),
      catchError(error => {
        this.activeAccount.next(null);
        this.activeEnvironmentModel.next(null);
        this.notificationService.showInfo('You have been logged out');
        return of(true); // Always consider logout successful
      })
    );
  }

}
