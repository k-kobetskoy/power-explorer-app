import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { AccountInfo } from '../../models/account-info';
import { EnvironmentModel } from '../../models/environment-model';
import { AuthProvider } from '../auth-provider';
import { CHROME_API } from './chrome-api';
import { ExtensionConnectionStore } from './extension-connection-store';
import { FakeChrome } from './fake-chrome';

describe('ExtensionConnectionStore', () => {
  const environment = (name: string): EnvironmentModel => ({
    url: `https://${name}.crm.dynamics.com`,
    apiUrl: `https://${name}.crm.dynamics.com`,
    friendlyName: name,
    urlName: name
  });

  let chrome: FakeChrome;
  let auth: jasmine.SpyObj<Pick<AuthProvider, 'getToken' | 'login'>>;
  let accountChanged: Subject<AccountInfo | null>;
  let announced: (EnvironmentModel | null)[];
  let store: ExtensionConnectionStore;
  let whoAmI: jasmine.Spy;
  let restoreSession: jasmine.Spy;

  function createStore(): ExtensionConnectionStore {
    TestBed.resetTestingModule().configureTestingModule({
      providers: [
        ExtensionConnectionStore,
        { provide: CHROME_API, useValue: chrome },
        { provide: AuthProvider, useValue: { ...auth, rememberSession: async () => restoreSession, activeAccountChanged$: accountChanged } }
      ]
    });
    const created = TestBed.inject(ExtensionConnectionStore);
    created.activeChanged$.subscribe(active => announced.push(active));
    return created;
  }

  beforeEach(() => {
    chrome = new FakeChrome();
    auth = jasmine.createSpyObj('AuthProvider', ['getToken', 'login']);
    auth.getToken.and.resolveTo({ success: true, accessToken: 'token' });
    accountChanged = new Subject();
    announced = [];
    whoAmI = spyOn(window, 'fetch').and.callFake(async () => new Response('{}'));
    restoreSession = jasmine.createSpy('restoreSession').and.resolveTo();
    store = createStore();
  });

  it('starts empty', async () => {
    expect(await store.getEnvironments()).toEqual([]);
    expect(await store.getActive()).toBeNull();
  });

  it('saves the environment, makes it active and announces it on connect', async () => {
    expect(await store.connect(environment('one'))).toEqual({ success: true });

    expect(whoAmI.calls.mostRecent().args[0]).toBe('https://one.crm.dynamics.com/api/data/v9.2/WhoAmI');
    expect(await store.getActive()).toEqual(environment('one'));
    expect(await store.getEnvironments()).toEqual([environment('one')]);
    expect(announced).toEqual([environment('one')]);
    expect(auth.login).not.toHaveBeenCalled();
    expect(chrome.sessionData).toEqual({});
  });

  it('restores the active environment after a restart', async () => {
    await store.connect(environment('one'));

    expect(await createStore().getActive()).toEqual(environment('one'));
  });

  it('lists the most recent first, without duplicates, six at most', async () => {
    for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'c']) {
      await store.connect(environment(name));
    }

    expect((await store.getEnvironments()).map(saved => saved.friendlyName)).toEqual(['c', 'g', 'f', 'e', 'd', 'b']);
  });

  for (const answer of [{ success: false, loginRequired: true }, { success: false, refused: true }]) {
    it(`signs in first when the token answer is ${JSON.stringify(answer)}`, async () => {
      auth.getToken.and.returnValues(Promise.resolve(answer), Promise.resolve({ success: true, accessToken: 'token' }));
      auth.login.and.resolveTo({ success: true });

      expect((await store.connect(environment('one'))).success).toBeTrue();
      expect(auth.login).toHaveBeenCalledOnceWith(environment('one'));
    });
  }

  it('stays where it was when the sign-in fails', async () => {
    await store.connect(environment('one'));
    auth.getToken.and.resolveTo({ success: false, loginRequired: true });
    auth.login.and.resolveTo({ success: false, error: 'closed' });

    expect((await store.connect(environment('two'))).reason).toBe('sign-in');

    expect(await store.getActive()).toEqual(environment('one'));
    expect(await store.getEnvironments()).toEqual([environment('one')]);
    expect(announced).toEqual([environment('one')]);
  });

  it('does not connect on another token error', async () => {
    auth.getToken.and.resolveTo({ success: false, error: 'offline' });

    expect(await store.connect(environment('one'))).toEqual({ success: false, reason: 'token', error: 'offline' });
    expect(auth.login).not.toHaveBeenCalled();
    expect(await store.getActive()).toBeNull();
  });

  it('accepts Dataverse addresses only', async () => {
    const foreign = { ...environment('one'), url: 'https://example.com', apiUrl: 'https://example.com' };

    expect((await store.connect(foreign)).reason).toBe('invalid-url');
    expect(auth.getToken).not.toHaveBeenCalled();
    expect(chrome.localData).toEqual({});
  });

  it('changes nothing and brings the account back when the environment refuses it', async () => {
    await store.connect(environment('one'));
    whoAmI.and.callFake(async () => new Response('{}', { status: 403 }));

    expect((await store.connect(environment('two'))).reason).toBe('access-denied');

    expect(restoreSession).toHaveBeenCalledTimes(1);
    expect(await store.getActive()).toEqual(environment('one'));
    expect(await store.getEnvironments()).toEqual([environment('one')]);
    expect(announced).toEqual([environment('one')]);
  });

  it('lets only the latest of two connects change the environment', async () => {
    const first = store.connect(environment('one'));
    const second = store.connect(environment('two'));

    expect((await first).reason).toBe('superseded');
    expect((await second).success).toBeTrue();
    expect(await store.getEnvironments()).toEqual([environment('two')]);
  });

  it('removes a saved environment and keeps the others and the active one', async () => {
    await store.connect(environment('one'));
    await store.connect(environment('two'));

    await store.remove(environment('one'));

    expect(await store.getEnvironments()).toEqual([environment('two')]);
    expect(await store.getActive()).toEqual(environment('two'));
  });

  it('disconnects on logout and keeps the saved environments', async () => {
    await store.connect(environment('one'));

    accountChanged.next(null);
    await new Promise(resolve => setTimeout(resolve));

    expect(await store.getActive()).toBeNull();
    expect(await store.getEnvironments()).toEqual([environment('one')]);
    expect(announced).toEqual([environment('one'), null]);
  });

  it('stays connected when an account signs in', async () => {
    await store.connect(environment('one'));

    accountChanged.next({ name: 'Tester' });
    await new Promise(resolve => setTimeout(resolve));

    expect(await store.getActive()).toEqual(environment('one'));
  });
});
