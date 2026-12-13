import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER, Subject } from 'rxjs';
import { EnvironmentModel } from '../models/environment-model';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from '../models/tokens';
import { DesktopAuthService } from './desktop-auth.service';
import { AuthProvider } from '../platform/auth-provider';
import { ConnectionStore } from '../platform/connection-store';
import { ErrorDialogService } from './error-dialog.service';
import { NotificationService } from './notification.service';
import { AccountInfo } from '../models/account-info';
import { CacheStorageService } from './data-sorage/cache-storage.service';

describe('DesktopAuthService sign-in prompt', () => {
  const environment = { url: 'https://org.crm.dynamics.com', friendlyName: 'Test' } as EnvironmentModel;

  let environment$: BehaviorSubject<EnvironmentModel>;
  let closed$: Subject<boolean>;
  let dialog: jasmine.SpyObj<ErrorDialogService>;
  let login: jasmine.Spy;
  let finishLogin: (result: { success: boolean }) => void;
  let service: DesktopAuthService;

  beforeEach(() => {
    environment$ = new BehaviorSubject<EnvironmentModel>(environment);
    dialog = jasmine.createSpyObj<ErrorDialogService>('ErrorDialogService', ['showError']);
    dialog.showError.and.callFake(() => {
      closed$ = new Subject<boolean>();
      return { afterClosed: () => closed$ } as any;
    });
    login = jasmine.createSpy('login').and.callFake(() => new Promise(resolve => finishLogin = resolve));

    TestBed.configureTestingModule({
      providers: [
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: environment$ },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) },
        { provide: AuthProvider, useValue: { login, activeAccountChanged$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: dialog },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showSuccess', 'showError', 'showInfo']) }
      ]
    });
    service = TestBed.inject(DesktopAuthService);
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

  it('does not sign in when the prompt is dismissed, and may prompt again later', () => {
    service.offerSignIn(environment);
    answer(false);
    service.offerSignIn(environment);

    expect(login).not.toHaveBeenCalled();
    expect(dialog.showError).toHaveBeenCalledTimes(2);
  });

  it('signs in once on request and stays quiet until the sign-in ends', async () => {
    service.offerSignIn(environment);
    answer(true);
    service.offerSignIn(environment);

    expect(login).toHaveBeenCalledOnceWith(environment);
    expect(dialog.showError).toHaveBeenCalledTimes(1);

    finishLogin({ success: false });
    await new Promise(resolve => setTimeout(resolve));
    service.offerSignIn(environment);

    expect(dialog.showError).toHaveBeenCalledTimes(2);
    // a failed sign-in keeps the environment
    expect(environment$.value).toBe(environment);
  });
});

describe('DesktopAuthService logout', () => {
  const environment = { url: 'https://org.crm.dynamics.com', friendlyName: 'Test' } as EnvironmentModel;

  [
    ['succeeds', () => Promise.resolve()],
    ['fails', () => Promise.reject(new Error('boom'))]
  ].forEach(([outcome, logout]: [string, () => Promise<void>]) => {
    it(`clears the metadata cache and the environment when the platform logout ${outcome}`, done => {
      const environment$ = new BehaviorSubject<EnvironmentModel>(environment);
      TestBed.configureTestingModule({
        providers: [
          { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: environment$ },
          { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) },
          { provide: AuthProvider, useValue: { logout, activeAccountChanged$: NEVER } },
          { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
          { provide: ErrorDialogService, useValue: {} },
          { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showInfo']) }
        ]
      });
      const cache = TestBed.inject(CacheStorageService);
      cache.setItem(['account'], 'key');
      const held$ = cache.getItem<string[]>('key');

      TestBed.inject(DesktopAuthService).logout().subscribe(() => {
        expect(cache.getItem('key').value).toBeNull();
        // whoever holds the old entry is not sent null
        expect(held$.value).toEqual(['account']);
        expect(environment$.value).toBeNull();
        done();
      });
    });
  });
});

describe('DesktopAuthService signIn', () => {
  const environment = { url: 'https://org.crm.dynamics.com', friendlyName: 'Test' } as EnvironmentModel;

  function setUp(previous: AccountInfo, signedIn: AccountInfo) {
    const environment$ = new BehaviorSubject<EnvironmentModel>(environment);
    TestBed.configureTestingModule({
      providers: [
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: environment$ },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(previous) },
        { provide: AuthProvider, useValue: { signIn: () => Promise.resolve({ success: true, account: signedIn }), activeAccountChanged$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: {} },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showInfo']) }
      ]
    });
    const cache = TestBed.inject(CacheStorageService);
    cache.setItem(['account'], 'key');
    return { cache, environment$, service: TestBed.inject(DesktopAuthService) };
  }

  it('clears the metadata cache and republishes the environment when another account signs in', done => {
    const { cache, environment$, service } = setUp({ homeAccountId: 'one', name: 'A' }, { homeAccountId: 'two', name: 'A' });
    const published: EnvironmentModel[] = [];
    environment$.subscribe(value => published.push(value));

    service.signIn().subscribe(() => {
      expect(cache.getItem('key').value).toBeNull();
      // the streams ask for the metadata again
      expect(published.length).toBe(2);
      done();
    });
  });

  it('keeps the metadata cache when the same account signs in again', done => {
    const { cache, service } = setUp({ homeAccountId: 'one', name: 'A' }, { homeAccountId: 'one', name: 'A' });

    service.signIn().subscribe(() => {
      expect(cache.getItem('key').value).toEqual(['account']);
      done();
    });
  });

  it('clears the metadata cache for another account with the same display name', done => {
    const { cache, service } = setUp({ homeAccountId: 'oid-1.tid', name: 'Same Name' }, { homeAccountId: 'oid-2.tid', name: 'Same Name' });

    service.signIn().subscribe(() => {
      expect(cache.getItem('key').value).toBeNull();
      done();
    });
  });

  it('compares the display name when the account has no other identity', done => {
    const { cache, service } = setUp({ name: 'A' }, { name: 'B' });

    service.signIn().subscribe(() => {
      expect(cache.getItem('key').value).toBeNull();
      done();
    });
  });
});
