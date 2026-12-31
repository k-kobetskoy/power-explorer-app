import { DestroyRef, Inject, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { BehaviorSubject, Observable, from, of } from 'rxjs';
import { map, catchError, tap, filter, finalize, switchMap, distinctUntilChanged, take, takeUntil } from 'rxjs/operators';
import { SignInState } from '../tabs/sign-in-state';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';
import { NotificationService } from './notification.service';
import { AuthProvider, LoginResult, TokenResult } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { ErrorDialogService } from './error-dialog.service';
import { SessionStore } from './session-store';
import { SESSION_ID } from './session-id';
import { ConnectResult, connectFailure } from '../../../shared/connect-environment';
import { TabAttention, TabMark } from '../tabs/tab-attention';

const CONNECTION_FAILED: TabMark = { kind: 'failed', reason: 'Connection failed' };

@Injectable()

export class SessionService {
  private signInPromptOpen = false;
  private readonly signInsInProgress = new BehaviorSubject(0);
  private readonly destroyRef = inject(DestroyRef);
  private readonly attention = inject(TabAttention);
  private readonly signInState = inject(SignInState);
  /** The stored connection is being checked: the result is told by a bar, not by a dialog */
  private checkingSignIn = false;

  /** Whether a connect or a sign-in of this session is running */
  readonly connecting$: Observable<boolean> = this.signInsInProgress.pipe(map(count => count > 0), distinctUntilChanged());

  constructor(
    private store: SessionStore,
    private authProvider: AuthProvider,
    private connectionStore: ConnectionStore,
    private notificationService: NotificationService,
    private errorDialogService: ErrorDialogService,
    @Inject(SESSION_ID) readonly sessionId: string
  ) {
    this.initializeListeners();
  }

  private initializeListeners(): void {
    // Active environment changes announced by the platform
    this.connectionStore.activeChanged$.pipe(
      filter(change => change.sessionId === this.sessionId),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ environment }) => {
      this.publishEnvironment(environment || null);
    });

    // Active account changes announced by the platform
    this.authProvider.activeAccountChanged$.pipe(
      filter(change => change.sessionId === this.sessionId),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ account }) => {
      this.store.setAccount(account || null);
    });

    // Another session signed this account in: the requests that wait for a sign-in can go again
    this.authProvider.signInCompleted$.pipe(
      filter(sessionId => sessionId === this.sessionId),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.store.announceSignInCompleted());

    this.store.signInCompleted$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.signInState.set(false));

    this.signInState.asked$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      if (this.store.environment) {
        this.offerSignIn(this.store.environment, true);
      }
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
      this.signInState.set(false);
      this.store.setEnvironment(environment);
    }
  }

  /** A failure is returned, not announced: the caller shows it next to what the user picked */
  setActiveEnvironment(environmentModel: EnvironmentModel): Observable<ConnectResult> {
    // Connecting may sign in by itself: no prompt on top of it
    this.countSignIns(1);

    return from(this.connectionStore.connect(this.sessionId, environmentModel)).pipe(
      finalize(() => this.countSignIns(-1)),
      tap(result => {
        if (result.success) {
          this.publishEnvironment(environmentModel);
          // Also for the environment the tab had already
          this.signInState.set(false);
          this.notificationService.showSuccess(`Connected to ${environmentModel.friendlyName}`);
        } else if (result.reason !== 'superseded') {
          this.attention.hold(CONNECTION_FAILED);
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
    return this.connectionStore.signInStarted$.pipe(
      filter(sessionId => sessionId === this.sessionId),
      map((): void => undefined)
    );
  }

  /** Signs in without choosing an environment. A session with an account expects that one */
  signIn(): Observable<LoginResult> {
    return this.signInWith(() => this.authProvider.signIn(this.sessionId));
  }

  /** The user picks the account, and the session changes to it */
  signInWithAnotherAccount(): Observable<LoginResult> {
    return this.signInWith(() => this.authProvider.signInWithAnotherAccount(this.sessionId));
  }

  /** Gives the session an account that is signed in already */
  useAccount(accountId: string): Observable<LoginResult> {
    return this.signInWith(() => this.authProvider.useAccount(this.sessionId, accountId));
  }

  getAccounts(): Observable<AccountInfo[]> {
    return from(this.authProvider.getAccounts());
  }

  /** For a closed tab. Not a logout: the account stays signed in */
  closeSession(): Observable<void> {
    return from(this.authProvider.closeSession(this.sessionId));
  }

  private countSignIns(change: 1 | -1): void {
    this.signInsInProgress.next(this.signInsInProgress.value + change);
  }

  private signInWith(signIn: () => Promise<LoginResult>): Observable<LoginResult> {
    this.countSignIns(1);

    return from(signIn()).pipe(
      finalize(() => this.countSignIns(-1)),
      tap(result => {
        if (result.success) {
          this.store.setAccount(result.account ?? null);
          // The requests that were waiting for a sign-in send themselves again
          this.store.announceSignInCompleted();
        } else {
          this.attention.hold(CONNECTION_FAILED);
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
    this.loadActiveAccount().subscribe();
  }

  /** Publishes the account of the session and returns it */
  loadActiveAccount(): Observable<AccountInfo | null> {
    return from(this.authProvider.getActiveAccount(this.sessionId)).pipe(
      catchError(error => {
        console.error('[DESKTOP-AUTH] Error getting the active account:', error?.message);
        return of(null);
      }),
      tap(account => this.store.setAccount(account))
    );
  }

  /**
   * Publishes the stored environment and asks for a token, without any sign-in page, to tell whether the tab needs
   * a sign-in. A network failure does not say that it does.
   */
  restoreConnection(): Observable<EnvironmentModel | null> {
    // Before the environment is published: the requests that follow it must not open a dialog
    this.checkingSignIn = true;
    return this.updateActiveEnvironment().pipe(
      tap(environment => environment ? this.checkSignIn(environment) : this.checkingSignIn = false));
  }

  private checkSignIn(environment: EnvironmentModel): void {
    this.getToken(environment).pipe(
      takeUntil(this.store.signInCompleted$),
      finalize(() => this.checkingSignIn = false),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(result =>
      this.signInState.set(!!result.loginRequired && this.store.environment?.apiUrl === environment.apiUrl));
  }

  /** Publishes the stored environment of the session and returns it */
  updateActiveEnvironment(): Observable<EnvironmentModel | null> {
    return from(this.connectionStore.getActive(this.sessionId)).pipe(
      catchError(error => {
        console.error('Error getting the active environment:', error?.message);
        return of(null);
      }),
      tap(environment => {
        if (environment) {
          this.publishEnvironment(environment);
        }
      }));
  }

  /**
   * Initiate the login process
   */
  login(environmentModel: EnvironmentModel): Observable<boolean> {
    return this.signInTo(environmentModel).pipe(
      tap(result => {
        if (result.success) {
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

  /** `login` without the toasts: the caller shows the outcome */
  signInTo(environmentModel: EnvironmentModel): Observable<LoginResult> {
    this.countSignIns(1);

    // A failed or abandoned sign-in leaves the active environment and account as they are
    return from(this.authProvider.login(this.sessionId, environmentModel)).pipe(
      finalize(() => this.countSignIns(-1)),
      tap(result => {
        if (result.success) {
          this.store.setAccount(result.account ?? null);
          // The requests that were waiting for this sign-in send themselves again. If the user moved
          // to another environment or logged out meanwhile, they follow that instead
          this.store.announceSignInCompleted();
        }
      })
    );
  }

  /**
   * Ask the user to sign in again. Does nothing while a prompt is open or a sign-in is running,
   * so any number of failed requests produce one prompt. A tab that says it in a bar asks only
   * for what the user did (`asked`). A prompt that ends without a sign-in leaves the tab saying it in the bar.
   */
  offerSignIn(environmentModel: EnvironmentModel, asked = false): void {
    if (!asked && (this.checkingSignIn || this.signInState.isNeeded)) {
      return;
    }
    if (this.signInPromptOpen || this.signInsInProgress.value > 0) {
      return;
    }
    this.signInPromptOpen = true;
    const { account } = this.store;
    let signedIn = false;
    const completed = this.store.signInCompleted$.pipe(take(1)).subscribe(() => signedIn = true);

    const prompt = this.errorDialogService.showError({
      title: 'Sign in required',
      message: `Sign in to continue working with ${environmentModel.friendlyName}.`,
      actionLabel: 'Sign in'
    }, { kind: 'waits', reason: 'Sign in required' });

    // Another tab may sign this account in while the prompt is open or waits for this one
    const signedInElsewhere = this.authProvider.signInCompleted$.pipe(
      filter(sessionId => sessionId === this.sessionId),
      take(1)
    ).subscribe(() => prompt.dismiss());

    prompt.afterClosed().pipe(
      tap(() => {
        this.signInPromptOpen = false;
        signedInElsewhere.unsubscribe();
      }),
      switchMap(accepted => accepted ? this.login(environmentModel) : of(false))
    ).subscribe(success => {
      completed.unsubscribe();
      // Not when the tab has moved to another environment or logged out meanwhile
      const sameSession = this.store.environment?.url === environmentModel.url && (!account || !!this.store.account);
      if (!success && !signedIn && sameSession) {
        this.signInState.set(true);
      }
    });
  }

  /**
   * Get an access token for the specified environment
   */
  getToken(environmentModel: EnvironmentModel): Observable<TokenResult> {
    const unavailable: TokenResult = { success: false, error: 'Could not get an access token' };

    return from(this.authProvider.getToken(this.sessionId, environmentModel)).pipe(
      catchError(() => of(unavailable))
    );
  }

  /**
   * Log the user out
   */
  logout(): Observable<boolean> {
    return from(this.authProvider.logout(this.sessionId)).pipe(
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
