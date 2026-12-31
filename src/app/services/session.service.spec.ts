import type { Mock, MockedObject } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, NEVER, Subject } from 'rxjs';
import { SessionStore } from './session-store';
import { sessionOf } from './session-store.testing';
import { EnvironmentModel } from '../models/environment-model';
import { SessionService } from './session.service';
import { SignInState } from '../tabs/sign-in-state';
import { AuthProvider } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { ErrorDialogService } from './error-dialog.service';
import { NotificationService } from './notification.service';
import { AccountInfo } from '../models/account-info';
import { CacheStorageService } from './data-sorage/cache-storage.service';
import { FIRST_SESSION_ID } from '../../../shared/sessions';

describe('SessionService sign-in prompt', () => {
  const environment = { url: 'https://org.crm.dynamics.com', friendlyName: 'Test' } as EnvironmentModel;

  let session: SessionStore;
  let closed$: Subject<boolean>;
  let dialog: MockedObject<ErrorDialogService>;
  let login: Mock;
  let finishLogin: (result: { success: boolean }) => void;
  let service: SessionService;
  let signInCompleted$: Subject<string>;
  let dismiss: Mock;

  beforeEach(() => {
    session = sessionOf(environment);
    dialog = {
      showError: vi.fn().mockName('ErrorDialogService.showError')
    } as unknown as MockedObject<ErrorDialogService>;
    dialog.showError.mockImplementation(() => {
      closed$ = new Subject<boolean>();
      return { afterClosed: () => closed$, dismiss } as any;
    });
    dismiss = vi.fn().mockName('dismiss');
    signInCompleted$ = new Subject<string>();
    login = vi.fn().mockName('login').mockImplementation(() => new Promise(resolve => finishLogin = resolve));

    TestBed.configureTestingModule({
      providers: [
        { provide: SessionStore, useValue: session },
        { provide: AuthProvider, useValue: { login, activeAccountChanged$: NEVER, signInCompleted$ } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: dialog },
        { provide: NotificationService, useValue: {
            showSuccess: vi.fn().mockName('NotificationService.showSuccess'),
            showError: vi.fn().mockName('NotificationService.showError'),
            showInfo: vi.fn().mockName('NotificationService.showInfo')
          } }
      ]
    });
    service = TestBed.inject(SessionService);
  });

  const answer = (accepted: boolean) => {
    closed$.next(accepted);
    closed$.complete();
  };

  it('shows one prompt for any number of failed requests', () => {
    service.offerSignIn(environment);
    service.offerSignIn(environment);

    expect(dialog.showError).toHaveBeenCalledTimes(1);
  });

  it('does not sign in when the prompt is dismissed, and prompts again only for what the user does', () => {
    service.offerSignIn(environment);
    answer(false);
    service.offerSignIn(environment);
    expect(dialog.showError).toHaveBeenCalledTimes(1);

    service.offerSignIn(environment, true);

    expect(login).not.toHaveBeenCalled();
    expect(dialog.showError).toHaveBeenCalledTimes(2);
  });

  it('signs in once on request and stays quiet until the sign-in ends', async () => {
    service.offerSignIn(environment);
    answer(true);
    service.offerSignIn(environment);

    expect(login).toHaveBeenCalledExactlyOnceWith(FIRST_SESSION_ID, environment);
    expect(dialog.showError).toHaveBeenCalledTimes(1);

    finishLogin({ success: false });
    await new Promise(resolve => setTimeout(resolve));
    service.offerSignIn(environment, true);

    expect(dialog.showError).toHaveBeenCalledTimes(2);
    // a failed sign-in keeps the environment
    expect(session.environment).toBe(environment);
  });

  it('closes the prompt when another tab signs the account in', () => {
    service.offerSignIn(environment);
    signInCompleted$.next('another session');

    expect(dismiss).not.toHaveBeenCalled();

    signInCompleted$.next(FIRST_SESSION_ID);

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(login).not.toHaveBeenCalled();
  });

  const signInNeeded = () => TestBed.inject(SignInState).isNeeded;
  const settle = () => new Promise(resolve => setTimeout(resolve));

  it('says that the sign-in is still needed when the prompt is closed, and prompts again only when asked', () => {
    service.offerSignIn(environment);
    answer(false);
    service.offerSignIn(environment);

    expect(signInNeeded()).toBe(true);
    expect(dialog.showError).toHaveBeenCalledTimes(1);

    TestBed.inject(SignInState).ask();

    expect(dialog.showError).toHaveBeenCalledTimes(2);
  });

  it('says that the sign-in is still needed after a failed sign-in', async () => {
    service.offerSignIn(environment);
    answer(true);
    finishLogin({ success: false });
    await settle();

    expect(signInNeeded()).toBe(true);
  });

  it('needs no sign-in after a successful one', async () => {
    service.offerSignIn(environment);
    answer(true);
    finishLogin({ success: true });
    await settle();

    expect(signInNeeded()).toBe(false);
  });

  it('needs no sign-in when another tab signed the account in', () => {
    service.offerSignIn(environment);
    signInCompleted$.next(FIRST_SESSION_ID);
    answer(false);

    expect(signInNeeded()).toBe(false);
  });

  it('leaves the state off when the tab moved to another environment meanwhile', () => {
    service.offerSignIn(environment);
    session.setEnvironment({ url: 'https://other.crm.dynamics.com', friendlyName: 'Other' } as EnvironmentModel);
    answer(false);

    expect(signInNeeded()).toBe(false);
  });

  it('leaves the state off when the tab logged out of the account meanwhile', () => {
    session.setAccount({ name: 'A' } as AccountInfo);
    service.offerSignIn(environment);
    session.setAccount(null);
    answer(false);

    expect(signInNeeded()).toBe(false);
  });
});

describe('SessionService logout', () => {
  const environment = { url: 'https://org.crm.dynamics.com', friendlyName: 'Test' } as EnvironmentModel;

  [
    ['succeeds', () => Promise.resolve()],
    ['fails', () => Promise.reject(new Error('boom'))]
  ].forEach(([outcome, logout]: [string, () => Promise<void>]) => {
    it(`clears the metadata cache and the environment when the platform logout ${outcome}`, async () => {
      const session = sessionOf(environment);
      TestBed.configureTestingModule({
        providers: [
          { provide: SessionStore, useValue: session },
          { provide: AuthProvider, useValue: { logout, activeAccountChanged$: NEVER, signInCompleted$: NEVER } },
          { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
          { provide: ErrorDialogService, useValue: {} },
          { provide: NotificationService, useValue: {
              showInfo: vi.fn().mockName('NotificationService.showInfo')
            } }
        ]
      });
      const cache = TestBed.inject(CacheStorageService);
      cache.setItem(['account'], 'key');
      const held$ = cache.getItem<string[]>('key');

      await firstValueFrom(TestBed.inject(SessionService).logout());
      expect(cache.getItem('key').value).toBeNull();
      // whoever holds the old entry is not sent null
      expect(held$.value).toEqual(['account']);
      expect(session.environment).toBeNull();
    });
  });
});

describe('SessionService signIn', () => {
  const environment = { url: 'https://org.crm.dynamics.com', friendlyName: 'Test' } as EnvironmentModel;

  function setUp(previous: AccountInfo, signedIn: AccountInfo) {
    const session = sessionOf(environment, previous);
    TestBed.configureTestingModule({
      providers: [
        { provide: SessionStore, useValue: session },
        { provide: AuthProvider, useValue: { signIn: () => Promise.resolve({ success: true, account: signedIn }), activeAccountChanged$: NEVER, signInCompleted$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: {} },
        { provide: NotificationService, useValue: {
            showInfo: vi.fn().mockName('NotificationService.showInfo')
          } }
      ]
    });
    const cache = TestBed.inject(CacheStorageService);
    cache.setItem(['account'], 'key');
    return { cache, session, service: TestBed.inject(SessionService) };
  }

  it('clears the metadata cache when another account signs in', async () => {
    const { cache, service } = setUp({ homeAccountId: 'one', name: 'A' }, { homeAccountId: 'two', name: 'A' });

    await firstValueFrom(service.signIn());
    expect(cache.getItem('key').value).toBeNull();
  });

  it('announces the completed sign-in without publishing the environment again', async () => {
    const { session, service } = setUp({ homeAccountId: 'one', name: 'A' }, { homeAccountId: 'one', name: 'A' });
    const published: (EnvironmentModel | null)[] = [];
    let announced = 0;
    session.environment$.subscribe(value => published.push(value));
    session.signInCompleted$.subscribe(() => announced++);

    await firstValueFrom(service.signIn());
    expect(announced).toBe(1);
    expect(published.length).toBe(1);
  });

  it('keeps the metadata cache when the same account signs in again', async () => {
    const { cache, service } = setUp({ homeAccountId: 'one', name: 'A' }, { homeAccountId: 'one', name: 'A' });

    await firstValueFrom(service.signIn());
    expect(cache.getItem('key').value).toEqual(['account']);
  });

  it('clears the metadata cache for another account with the same display name', async () => {
    const { cache, service } = setUp({ homeAccountId: 'oid-1.tid', name: 'Same Name' }, { homeAccountId: 'oid-2.tid', name: 'Same Name' });

    await firstValueFrom(service.signIn());
    expect(cache.getItem('key').value).toBeNull();
  });

  it('compares the display name when the account has no other identity', async () => {
    const { cache, service } = setUp({ name: 'A' }, { name: 'B' });

    await firstValueFrom(service.signIn());
    expect(cache.getItem('key').value).toBeNull();
  });
});
