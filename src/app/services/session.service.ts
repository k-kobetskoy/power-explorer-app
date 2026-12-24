import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { Observable, from, of } from 'rxjs';
import { map, catchError, tap, finalize, switchMap } from 'rxjs/operators';
import { EnvironmentModel } from '../models/environment-model';
import { NotificationService } from './notification.service';
import { AuthProvider, LoginResult, TokenResult } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { ErrorDialogService } from './error-dialog.service';
import { SessionStore } from './session-store';
import { ConnectResult, connectFailure } from '../../../shared/connect-environment';

@Injectable()

export class SessionService {
  private signInPromptOpen = false;
  private signInsInProgress = 0;
  private readonly destroyRef = inject(DestroyRef);

  constructor(
    private store: SessionStore,
    private authProvider: AuthProvider,
    private connectionStore: ConnectionStore,
    private notificationService: NotificationService,
    private errorDialogService: ErrorDialogService
  ) {
    this.initializeListeners();
  }

  private initializeListeners(): void {
    // Active environment changes announced by the platform
    this.connectionStore.activeChanged$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(environment => {
      this.publishEnvironment(environment || null);
    });

    // Active account changes announced by the platform
    this.authProvider.activeAccountChanged$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(account => {
      this.store.setAccount(account || null);
    });
  }

  // The platform announces a change and the call that caused it returns the same model:
  // publishing it twice would restart every request that follows the environment
  private publishEnvironment(environment: EnvironmentModel | null): void {
    const current = this.store.environment;
    const unchanged = current?.apiUrl === environment?.apiUrl
      && current?.url === environment?.url
      && current?.friendlyName === environment?.friendlyName;

    if (!unchanged) {
      this.store.setEnvironment(environment);
    }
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
          this.store.setAccount(result.account ?? null);
          // The requests that were waiting for a sign-in send themselves again
          this.store.announceSignInCompleted();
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
        this.store.setAccount(account);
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
          this.store.setAccount(result.account ?? null);
          // The requests that were waiting for this sign-in send themselves again. If the user moved
          // to another environment or logged out meanwhile, they follow that instead
          this.store.announceSignInCompleted();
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
    // The metadata cache drops what it holds for this session by itself
    this.store.setAccount(null);
    this.store.setEnvironment(null);
    this.notificationService.showInfo('You have been logged out');
  }

}
